package com.skybook.controller;

import com.skybook.entity.TaiKhoan;
import com.skybook.repository.TaiKhoanRepository;
import com.skybook.security.JwtTokenProvider;
import com.skybook.service.EmailService;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.web.bind.annotation.*;

import java.security.SecureRandom;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Pattern;

/**
 * =========================================================================
 * CONTROLLER XÁC THỰC TÀI KHOẢN — ĐƯỜNG DẪN GỐC: /api/auth
 * Gồm 3 luồng chính:
 *  - PHẦN 1 (/register): Kiểm tra dữ liệu đăng ký, tạo & gửi mã OTP 6 số qua Gmail.
 *  - PHẦN 2 (/verify-otp): Xác thực mã OTP (hiệu lực 5 phút), lưu TAI_KHOAN & KHACH_HANG.
 *  - PHẦN 3 (/login): Đăng nhập bằng Email hoặc Họ tên, kiểm tra khóa (BI_KHOA) & cấp JWT.
 * =========================================================================
 */
@RestController
@RequestMapping("/api/auth")
@CrossOrigin(origins = "*")
public class AuthController {

    private static final Pattern HAS_LETTER = Pattern.compile("[A-Za-z\\p{L}]");
    private static final Pattern HAS_DIGIT = Pattern.compile("[0-9]");
    private static final Pattern HAS_SPECIAL = Pattern.compile("[^A-Za-z0-9\\p{L}\\s]");
    private static final long OTP_TTL_SECONDS = 300L; // Mã OTP có hiệu lực 5 phút (300 giây)

    private final TaiKhoanRepository taiKhoanRepo;
    private final PasswordEncoder passwordEncoder;
    private final JwtTokenProvider jwtProvider;
    private final EmailService emailService;
    private final JdbcTemplate jdbc;
    private final SecureRandom random = new SecureRandom();

    // Lưu tạm thông tin chờ xác thực OTP và bộ nhớ đệm hồ sơ khách hàng
    private final Map<String, PendingRegistration> pendingMap = new ConcurrentHashMap<>();
    private final Map<String, PendingReset> resetOtpMap = new ConcurrentHashMap<>();
    private final Map<String, UserProfile> profileCache = new ConcurrentHashMap<>();

    // Record gọn nhẹ thay thế các lớp dữ liệu nội bộ dài dòng
    private record PendingRegistration(String hoTen, String email, String sdt, String encodedPassword, String otp, Instant expiresAt) {}
    private record PendingReset(String email, String otp, Instant expiresAt) {}
    private record UserProfile(String maKH, String hoTen, String sdt) {}

    public AuthController(TaiKhoanRepository taiKhoanRepo,
                          PasswordEncoder passwordEncoder,
                          JwtTokenProvider jwtProvider,
                          EmailService emailService,
                          JdbcTemplate jdbc) {
        this.taiKhoanRepo = taiKhoanRepo;
        this.passwordEncoder = passwordEncoder;
        this.jwtProvider = jwtProvider;
        this.emailService = emailService;
        this.jdbc = jdbc;
    }

    /* ==================== PHẦN 1: ĐĂNG KÝ & GỬI MÃ OTP QUA GMAIL ==================== */
    @PostMapping("/register")
    public ResponseEntity<?> register(@RequestBody Map<String, String> req) {
        String hoTen = safeTrim(req.get("hoTen"));
        String email = safeTrim(req.get("email")).toLowerCase(Locale.ROOT);
        String sdt = safeTrim(req.get("sdt"));
        String password = req.get("password") == null ? "" : req.get("password");

        // 1. Kiểm tra định dạng đầu vào và trùng lặp dữ liệu
        if (hoTen.isEmpty() || email.isEmpty() || sdt.isEmpty() || password.isEmpty()) {
            return errorResponse(HttpStatus.BAD_REQUEST, "Vui lòng điền đầy đủ thông tin đăng ký!");
        }
        if (!isStrongPassword(password)) {
            return errorResponse(HttpStatus.BAD_REQUEST, "Mật khẩu chưa đủ mạnh! Cần tối thiểu 8 ký tự gồm chữ cái, chữ số và ký tự đặc biệt.");
        }
        if (!sdt.matches("^0\\d{9}$")) {
            return errorResponse(HttpStatus.BAD_REQUEST, "Số điện thoại phải gồm đúng 10 chữ số bắt đầu bằng 0!");
        }
        if (taiKhoanRepo.findByEmail(email).isPresent()) {
            return errorResponse(HttpStatus.BAD_REQUEST, "Email này đã được sử dụng cho một tài khoản khác!");
        }
        if (isDuplicateName(hoTen)) {
            return errorResponse(HttpStatus.BAD_REQUEST, "Tên tài khoản (Họ và tên) này đã tồn tại, vui lòng nhập tên khác!");
        }
        if (isDuplicatePhone(sdt)) {
            return errorResponse(HttpStatus.BAD_REQUEST, "Số điện thoại này đã được đăng ký cho tài khoản khác!");
        }

        // 2. Sinh mã OTP 6 chữ số và gửi tới email người dùng
        String otp = String.format("%06d", random.nextInt(1_000_000));
        boolean sentRealMail;
        try {
            sentRealMail = emailService.sendOtpEmail(email, hoTen, otp);
        } catch (Exception ex) {
            return errorResponse(HttpStatus.INTERNAL_SERVER_ERROR, ex.getMessage());
        }

        // 3. Lưu tạm thông tin kèm mật khẩu đã mã hóa BCrypt để chờ bước xác nhận OTP
        pendingMap.put(email, new PendingRegistration(
                hoTen, email, sdt, passwordEncoder.encode(password), otp, Instant.now().plusSeconds(OTP_TTL_SECONDS)));

        if (!sentRealMail) {
            return ResponseEntity.ok(Map.of(
                    "message", "Máy chủ Cloud miễn phí chặn cổng gửi mail. Mã OTP xác thực của bạn là: " + otp,
                    "email", email,
                    "demoOtp", otp
            ));
        }

        return ResponseEntity.ok(Map.of(
                "message", "Đã gửi mã OTP 6 số tới hộp thư " + email,
                "email", email
        ));
    }

    /* ==================== PHẦN 2: XÁC THỰC MÃ OTP & TẠO TÀI KHOẢN ==================== */
    @PostMapping("/verify-otp")
    public ResponseEntity<?> verifyOtp(@RequestBody Map<String, String> req) {
        String email = safeTrim(req.get("email")).toLowerCase(Locale.ROOT);
        String otp = safeTrim(req.get("otp"));

        PendingRegistration pending = pendingMap.get(email);
        if (pending == null) {
            return errorResponse(HttpStatus.BAD_REQUEST, "Không tìm thấy yêu cầu xác thực OTP cho email này. Vui lòng đăng ký lại!");
        }
        if (Instant.now().isAfter(pending.expiresAt())) {
            pendingMap.remove(email);
            return errorResponse(HttpStatus.BAD_REQUEST, "Mã OTP đã hết hạn (quá 5 phút). Vui lòng đăng ký gửi lại mã mới!");
        }
        if (!pending.otp().equals(otp)) {
            return errorResponse(HttpStatus.BAD_REQUEST, "Mã OTP không chính xác, vui lòng kiểm tra lại Gmail!");
        }
        if (taiKhoanRepo.findByEmail(email).isPresent()) {
            pendingMap.remove(email);
            return errorResponse(HttpStatus.BAD_REQUEST, "Email này đã được kích hoạt trước đó!");
        }

        // Lưu tài khoản mới vào bảng TAI_KHOAN và thông tin khách hàng vào bảng KHACH_HANG
        String maTK = generateUniqueMaTK();
        TaiKhoan tk = new TaiKhoan();
        tk.setMaTK(maTK);
        tk.setEmail(email);
        tk.setMatKhau(pending.encodedPassword());
        tk.setVaiTro("KHACH_HANG");
        tk.setTrangThai("HOAT_DONG");
        tk.setMaOTP(otp);
        taiKhoanRepo.save(tk);

        String maKH = insertKhachHang(maTK, pending.hoTen(), pending.sdt());
        profileCache.put(email, new UserProfile(maKH, pending.hoTen(), pending.sdt()));
        pendingMap.remove(email);

        String token = jwtProvider.generateToken(tk.getMaTK(), tk.getEmail(), tk.getVaiTro());
        return ResponseEntity.ok(buildAuthResponse(token, tk, maKH, pending.hoTen(), pending.sdt()));
    }

    /* ==================== PHẦN 3: ĐĂNG NHẬP & CẤP TOKEN JWT ==================== */
    @PostMapping("/login")
    public ResponseEntity<?> login(@RequestBody Map<String, String> req) {
        String identifier = safeTrim(req.get("email"));
        String password = req.get("password") == null ? "" : req.get("password");

        if (identifier.isEmpty() || password.isEmpty()) {
            return errorResponse(HttpStatus.UNAUTHORIZED, "Bạn đã nhập sai tài khoản hoặc mật khẩu, xin nhập lại!");
        }

        // Cho phép đăng nhập bằng Email hoặc Họ tên khách hàng
        Optional<TaiKhoan> opt = taiKhoanRepo.findByEmail(identifier.toLowerCase(Locale.ROOT));
        if (opt.isEmpty()) {
            String resolvedEmail = resolveEmailByHoTen(identifier);
            if (resolvedEmail != null) {
                opt = taiKhoanRepo.findByEmail(resolvedEmail.toLowerCase(Locale.ROOT));
            }
        }
        if (opt.isEmpty()) {
            return errorResponse(HttpStatus.UNAUTHORIZED, "Bạn đã nhập sai tài khoản hoặc mật khẩu, xin nhập lại!");
        }

        // Kiểm tra mật khẩu (hỗ trợ cả mật khẩu mẫu thuần lẫn mật khẩu mã hóa BCrypt)
        TaiKhoan tk = opt.get();
        String storedPass = tk.getMatKhau() == null ? "" : tk.getMatKhau();
        boolean passOk = password.equals(storedPass)
                || (storedPass.startsWith("$2") && passwordEncoder.matches(password, storedPass));
        if (!passOk) {
            return errorResponse(HttpStatus.UNAUTHORIZED, "Bạn đã nhập sai tài khoản hoặc mật khẩu, xin nhập lại!");
        }

        // Chặn đăng nhập nếu tài khoản đã bị Quản trị viên khóa (BI_KHOA)
        if ("BI_KHOA".equalsIgnoreCase(tk.getTrangThai()) || "KHOA".equalsIgnoreCase(tk.getTrangThai())) {
            return errorResponse(HttpStatus.FORBIDDEN, "Tài khoản của bạn đang bị khóa, vui lòng liên hệ quản trị viên!");
        }

        UserProfile profile = loadUserProfile(tk);
        String token = jwtProvider.generateToken(tk.getMaTK(), tk.getEmail(), tk.getVaiTro());
        return ResponseEntity.ok(buildAuthResponse(token, tk, profile.maKH(), profile.hoTen(), profile.sdt()));
    }

    /* ==================== PHẦN 3B: QUÊN MẬT KHẨU (OTP) & ĐỔI MẬT KHẨU ==================== */
    @PostMapping("/forgot-password")
    public ResponseEntity<?> forgotPassword(@RequestBody Map<String, String> req) {
        String email = safeTrim(req.get("email")).toLowerCase(Locale.ROOT);
        if (email.isEmpty()) {
            return errorResponse(HttpStatus.BAD_REQUEST, "Vui lòng nhập email đã đăng ký tài khoản!");
        }
        Optional<TaiKhoan> opt = taiKhoanRepo.findByEmail(email);
        if (opt.isEmpty()) {
            return errorResponse(HttpStatus.NOT_FOUND, "Không tìm thấy tài khoản nào gắn với email này!");
        }
        TaiKhoan tk = opt.get();
        if ("BI_KHOA".equalsIgnoreCase(tk.getTrangThai()) || "KHOA".equalsIgnoreCase(tk.getTrangThai())) {
            return errorResponse(HttpStatus.FORBIDDEN, "Tài khoản đang bị khóa, vui lòng liên hệ quản trị viên!");
        }

        UserProfile profile = loadUserProfile(tk);
        String otp = String.format("%06d", random.nextInt(1_000_000));
        boolean sentRealMail;
        try {
            sentRealMail = emailService.sendOtpEmail(email, profile.hoTen(), otp);
        } catch (Exception ex) {
            return errorResponse(HttpStatus.INTERNAL_SERVER_ERROR, ex.getMessage());
        }

        resetOtpMap.put(email, new PendingReset(email, otp, Instant.now().plusSeconds(OTP_TTL_SECONDS)));

        if (!sentRealMail) {
            return ResponseEntity.ok(Map.of(
                    "message", "Máy chủ Cloud miễn phí chặn cổng gửi mail. Mã OTP đặt lại mật khẩu của bạn là: " + otp,
                    "email", email,
                    "demoOtp", otp
            ));
        }
        return ResponseEntity.ok(Map.of(
                "message", "Đã gửi mã OTP đặt lại mật khẩu tới hộp thư " + email,
                "email", email
        ));
    }

    @PostMapping("/reset-password")
    public ResponseEntity<?> resetPassword(@RequestBody Map<String, String> req) {
        String email = safeTrim(req.get("email")).toLowerCase(Locale.ROOT);
        String otp = safeTrim(req.get("otp"));
        String newPassword = req.get("newPassword") == null ? "" : req.get("newPassword");

        PendingReset pending = resetOtpMap.get(email);
        if (pending == null) {
            return errorResponse(HttpStatus.BAD_REQUEST, "Phiên đặt lại mật khẩu không tồn tại, vui lòng gửi lại mã OTP!");
        }
        if (Instant.now().isAfter(pending.expiresAt())) {
            resetOtpMap.remove(email);
            return errorResponse(HttpStatus.BAD_REQUEST, "Mã OTP đã hết hạn (quá 5 phút), vui lòng gửi lại mã mới!");
        }
        if (!pending.otp().equals(otp)) {
            return errorResponse(HttpStatus.BAD_REQUEST, "Mã OTP không chính xác, vui lòng kiểm tra lại!");
        }
        if (!isStrongPassword(newPassword)) {
            return errorResponse(HttpStatus.BAD_REQUEST, "Mật khẩu mới chưa đủ mạnh! Cần tối thiểu 8 ký tự gồm chữ cái, chữ số và ký tự đặc biệt.");
        }

        Optional<TaiKhoan> opt = taiKhoanRepo.findByEmail(email);
        if (opt.isEmpty()) {
            return errorResponse(HttpStatus.NOT_FOUND, "Không tìm thấy tài khoản!");
        }
        TaiKhoan tk = opt.get();
        tk.setMatKhau(passwordEncoder.encode(newPassword));
        tk.setMaOTP(otp);
        taiKhoanRepo.save(tk);
        resetOtpMap.remove(email);

        return ResponseEntity.ok(Map.of("message", "Đặt lại mật khẩu thành công! Bạn có thể đăng nhập bằng mật khẩu mới."));
    }

    @PostMapping("/change-password")
    public ResponseEntity<?> changePassword(@RequestBody Map<String, String> req) {
        String email = safeTrim(req.get("email")).toLowerCase(Locale.ROOT);
        String oldPassword = req.get("oldPassword") == null ? "" : req.get("oldPassword");
        String newPassword = req.get("newPassword") == null ? "" : req.get("newPassword");

        if (email.isEmpty() || oldPassword.isEmpty() || newPassword.isEmpty()) {
            return errorResponse(HttpStatus.BAD_REQUEST, "Vui lòng nhập đầy đủ mật khẩu hiện tại và mật khẩu mới!");
        }
        Optional<TaiKhoan> opt = taiKhoanRepo.findByEmail(email);
        if (opt.isEmpty()) {
            return errorResponse(HttpStatus.NOT_FOUND, "Không tìm thấy tài khoản!");
        }
        TaiKhoan tk = opt.get();
        String storedPass = tk.getMatKhau() == null ? "" : tk.getMatKhau();
        boolean passOk = oldPassword.equals(storedPass)
                || (storedPass.startsWith("$2") && passwordEncoder.matches(oldPassword, storedPass));
        if (!passOk) {
            return errorResponse(HttpStatus.BAD_REQUEST, "Mật khẩu hiện tại không chính xác!");
        }
        if (oldPassword.equals(newPassword)) {
            return errorResponse(HttpStatus.BAD_REQUEST, "Mật khẩu mới phải khác mật khẩu hiện tại!");
        }
        if (!isStrongPassword(newPassword)) {
            return errorResponse(HttpStatus.BAD_REQUEST, "Mật khẩu mới chưa đủ mạnh! Cần tối thiểu 8 ký tự gồm chữ cái, chữ số và ký tự đặc biệt.");
        }

        tk.setMatKhau(passwordEncoder.encode(newPassword));
        taiKhoanRepo.save(tk);
        return ResponseEntity.ok(Map.of("message", "Đổi mật khẩu thành công!"));
    }

    /* ==================== PHẦN 4: CÁC HÀM TIỆN ÍCH NỘI BỘ ==================== */
    private boolean isStrongPassword(String pwd) {
        return pwd.length() >= 8
                && HAS_LETTER.matcher(pwd).find()
                && HAS_DIGIT.matcher(pwd).find()
                && HAS_SPECIAL.matcher(pwd).find();
    }

    private String generateUniqueMaTK() {
        String id;
        do {
            id = "TK" + String.format("%06d", random.nextInt(1_000_000));
        } while (taiKhoanRepo.existsById(id));
        return id;
    }

    private boolean isDuplicateName(String hoTen) {
        if (profileCache.values().stream().anyMatch(p -> p.hoTen() != null && p.hoTen().equalsIgnoreCase(hoTen))) {
            return true;
        }
        try {
            Integer cnt = jdbc.queryForObject("SELECT COUNT(*) FROM KHACH_HANG WHERE LOWER(HoTen) = LOWER(?)", Integer.class, hoTen);
            return cnt != null && cnt > 0;
        } catch (Exception ignored) {
            return false;
        }
    }

    private boolean isDuplicatePhone(String sdt) {
        if (profileCache.values().stream().anyMatch(p -> sdt.equals(p.sdt()))) {
            return true;
        }
        for (String col : List.of("SDT", "SoDienThoai")) {
            try {
                Integer cnt = jdbc.queryForObject("SELECT COUNT(*) FROM KHACH_HANG WHERE " + col + " = ?", Integer.class, sdt);
                if (cnt != null && cnt > 0) return true;
            } catch (Exception ignored) {}
        }
        return false;
    }

    private String insertKhachHang(String maTK, String hoTen, String sdt) {
        String maKH = "KH" + maTK.substring(2);
        for (String col : List.of("SDT", "SoDienThoai")) {
            try {
                jdbc.update("INSERT INTO KHACH_HANG (MaKH, MaTK, HoTen, " + col + ") VALUES (?, ?, ?, ?)", maKH, maTK, hoTen, sdt);
                return maKH;
            } catch (Exception ignored) {}
        }
        return maKH;
    }

    private String resolveEmailByHoTen(String hoTen) {
        for (var entry : profileCache.entrySet()) {
            if (entry.getValue().hoTen() != null && entry.getValue().hoTen().equalsIgnoreCase(hoTen)) {
                return entry.getKey();
            }
        }
        try {
            List<String> list = jdbc.queryForList(
                    "SELECT tk.Email FROM TAI_KHOAN tk JOIN KHACH_HANG kh ON tk.MaTK = kh.MaTK WHERE LOWER(kh.HoTen) = LOWER(?)",
                    String.class, hoTen);
            return list.isEmpty() ? null : list.get(0);
        } catch (Exception ignored) {
            return null;
        }
    }

    private UserProfile loadUserProfile(TaiKhoan tk) {
        UserProfile cached = profileCache.get(tk.getEmail().toLowerCase(Locale.ROOT));
        if (cached != null) return cached;
        try {
            var rows = jdbc.queryForList("SELECT * FROM KHACH_HANG WHERE MaTK = ?", tk.getMaTK());
            if (!rows.isEmpty()) {
                var r = rows.get(0);
                String maKH = String.valueOf(r.getOrDefault("MaKH", tk.getMaTK()));
                String hoTen = String.valueOf(r.getOrDefault("HoTen", tk.getEmail()));
                Object phoneObj = r.containsKey("SDT") ? r.get("SDT") : r.get("SoDienThoai");
                return new UserProfile(maKH, hoTen, phoneObj == null ? "" : String.valueOf(phoneObj));
            }
        } catch (Exception ignored) {}
        return new UserProfile(tk.getMaTK(), tk.getEmail().split("@")[0], "");
    }

    private Map<String, Object> buildAuthResponse(String token, TaiKhoan tk, String maKH, String hoTen, String sdt) {
        return Map.of(
                "token", token,
                "user", Map.of(
                        "maTK", tk.getMaTK(),
                        "maKH", maKH,
                        "hoTen", hoTen,
                        "email", tk.getEmail(),
                        "sdt", sdt,
                        "vaiTro", Objects.requireNonNullElse(tk.getVaiTro(), "KHACH_HANG"),
                        "trangThai", Objects.requireNonNullElse(tk.getTrangThai(), "HOAT_DONG")
                )
        );
    }

    private ResponseEntity<Map<String, String>> errorResponse(HttpStatus status, String message) {
        return ResponseEntity.status(status).body(Map.of("error", message, "message", message));
    }

    private String safeTrim(String s) {
        return s == null ? "" : s.trim();
    }
}
