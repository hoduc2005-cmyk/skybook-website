package com.skybook.controller;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.security.SecureRandom;
import java.sql.Timestamp;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.*;

@RestController
@RequestMapping("/api/sync")
@CrossOrigin(origins = "*")
public class SyncController {

    private static final ZoneId VN_ZONE = ZoneId.of("Asia/Ho_Chi_Minh");
    private static final DateTimeFormatter ISO_MINUTE = DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm");
    private static final DateTimeFormatter VN_DISPLAY = DateTimeFormatter.ofPattern("HH:mm:ss dd/MM/yyyy");
    private static final DateTimeFormatter SQL_DT = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss");

    private final JdbcTemplate jdbc;
    private final SecureRandom random = new SecureRandom();

    public SyncController(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    /* ==================== 1. DỮ LIỆU CÔNG KHAI (CHUYẾN BAY, GHẾ, MÃ GIẢM GIÁ, ĐÁNH GIÁ) ==================== */
    @GetMapping("/public")
    @Transactional
    public ResponseEntity<?> getPublicData() {
        expireOverduePending();

        // 1. Chuyến bay
        List<Map<String, Object>> flightRows = jdbc.queryForList(
                "SELECT MaCB, MaHang, MaSBDi, MaSBDen, ThoiGianKhoiHanh, ThoiGianHaCanh, GiaVe, TrangThai FROM CHUYEN_BAY ORDER BY ThoiGianKhoiHanh ASC"
        );
        List<Map<String, Object>> flights = new ArrayList<>();
        for (Map<String, Object> r : flightRows) {
            Map<String, Object> f = new LinkedHashMap<>();
            f.put("maCB", str(r.get("MaCB")));
            f.put("maHang", str(r.get("MaHang")));
            f.put("maSBDi", str(r.get("MaSBDi")));
            f.put("maSBDen", str(r.get("MaSBDen")));
            f.put("thoiGianKhoiHanh", formatIsoMinute(r.get("ThoiGianKhoiHanh")));
            f.put("thoiGianHaCanh", formatIsoMinute(r.get("ThoiGianHaCanh")));
            f.put("giaVe", toDouble(r.get("GiaVe")));
            f.put("trangThai", str(r.get("TrangThai")));
            flights.add(f);
        }

        // 2. Ghế đang giữ / đã đặt theo từng chuyến bay
        Map<String, List<String>> occupiedSeats = new LinkedHashMap<>();
        for (Map<String, Object> f : flights) {
            occupiedSeats.put(str(f.get("maCB")), new ArrayList<>());
        }
        List<Map<String, Object>> seatRows = jdbc.queryForList(
                "SELECT MaCB, SoGhe FROM GHE_NGOI WHERE TrangThaiGhe IN ('DANG_GIU', 'DA_DAT')"
        );
        for (Map<String, Object> r : seatRows) {
            String maCB = str(r.get("MaCB"));
            String soGhe = str(r.get("SoGhe"));
            occupiedSeats.computeIfAbsent(maCB, k -> new ArrayList<>());
            if (!occupiedSeats.get(maCB).contains(soGhe)) {
                occupiedSeats.get(maCB).add(soGhe);
            }
        }

        // 3. Mã giảm giá
        List<Map<String, Object>> promoRows = jdbc.queryForList(
                "SELECT MaGG, TenMa, LoaiGiam, GiaTriGiam, NgayKetThuc FROM MA_GIAM_GIA"
        );
        List<Map<String, Object>> promos = new ArrayList<>();
        for (Map<String, Object> r : promoRows) {
            Map<String, Object> p = new LinkedHashMap<>();
            p.put("maGG", str(r.get("MaGG")));
            p.put("tenMa", str(r.get("TenMa")));
            p.put("loaiGiam", str(r.get("LoaiGiam")));
            p.put("giaTriGiam", toDouble(r.get("GiaTriGiam")));
            p.put("ngayHetHan", str(r.get("NgayKetThuc")));
            promos.add(p);
        }

        // 4. Đánh giá công khai
        List<Map<String, Object>> reviewRows = jdbc.queryForList(
                "SELECT dg.MaDG, dg.MaKH, kh.HoTen, dg.MaCB, dg.SoSao, dg.NoiDung, dg.TrangThai, DATE_FORMAT(dg.NgayTao, '%Y-%m-%dT%H:%i:%s') AS NgayTao " +
                "FROM DANH_GIA dg LEFT JOIN KHACH_HANG kh ON dg.MaKH = kh.MaKH " +
                "WHERE dg.TrangThai <> 'AN' ORDER BY dg.MaDG DESC"
        );
        List<Map<String, Object>> reviews = new ArrayList<>();
        for (Map<String, Object> r : reviewRows) {
            Map<String, Object> rv = new LinkedHashMap<>();
            rv.put("maDG", r.get("MaDG"));
            rv.put("maKH", str(r.get("MaKH")));
            rv.put("tenKH", r.get("HoTen") != null ? str(r.get("HoTen")) : str(r.get("MaKH")));
            rv.put("maCB", str(r.get("MaCB")));
            rv.put("soSao", toInt(r.get("SoSao"), 5));
            rv.put("noiDung", str(r.get("NoiDung")));
            rv.put("ngayDG", formatVnDisplay(r.get("NgayTao")));
            rv.put("trangThai", "CONG_KHAI");
            reviews.add(rv);
        }

        Map<String, Object> res = new LinkedHashMap<>();
        res.put("flights", flights);
        res.put("occupiedSeats", occupiedSeats);
        res.put("promos", promos);
        res.put("reviews", reviews);
        return ResponseEntity.ok(res);
    }

    /* ==================== 2. LẤY DANH SÁCH ĐƠN ĐẶT CHỖ TỪ TIDB CLOUD ==================== */
    @GetMapping("/bookings")
    @Transactional
    public ResponseEntity<?> getBookings(Authentication auth) {
        expireOverduePending();
        UserCtx user = resolveUser(auth);
        if (user == null) {
            return err(HttpStatus.UNAUTHORIZED, "Phiên đăng nhập không hợp lệ, vui lòng đăng nhập lại!");
        }

        boolean isStaffOrAdmin = "NHAN_VIEN".equalsIgnoreCase(user.vaiTro) || "QUAN_TRI".equalsIgnoreCase(user.vaiTro);
        String baseSql =
                "SELECT dc.MaDatCho, DATE_FORMAT(dc.NgayDat, '%Y-%m-%dT%H:%i:%s') AS NgayDat, DATE_FORMAT(dc.HanThanhToan, '%Y-%m-%dT%H:%i:%s') AS HanThanhToan, dc.TongTien, dc.TrangThai, dc.MaKH, " +
                "       ve.MaVe, ve.MaCB, ve.GiaVe, " +
                "       gh.SoGhe, gh.HangGhe, " +
                "       hk.HoTen AS TenHK, hk.CCCD, hk.NgaySinh, hk.GioiTinh, " +
                "       (SELECT tt.PhuongThuc FROM THANH_TOAN tt WHERE tt.MaDatCho = dc.MaDatCho ORDER BY tt.NgayThanhToan DESC LIMIT 1) AS PhuongThuc " +
                "FROM DAT_CHO dc " +
                "JOIN VE_MAY_BAY ve ON ve.MaDatCho = dc.MaDatCho " +
                "JOIN GHE_NGOI gh ON gh.MaGhe = ve.MaGhe " +
                "JOIN HANH_KHACH hk ON hk.MaHK = ve.MaHK ";

        List<Map<String, Object>> rows = isStaffOrAdmin
                ? jdbc.queryForList(baseSql + "ORDER BY dc.NgayDat DESC")
                : jdbc.queryForList(baseSql + "WHERE dc.MaKH = ? ORDER BY dc.NgayDat DESC", user.maKH);

        List<Map<String, Object>> list = new ArrayList<>();
        for (Map<String, Object> r : rows) {
            String dbStatus = str(r.get("TrangThai"));
            String uiStatus = "HET_HAN".equalsIgnoreCase(dbStatus) ? "DA_HUY_QUA_HAN" : dbStatus;
            boolean isPending = "CHO_THANH_TOAN".equalsIgnoreCase(dbStatus);
            Long expiresAt = isPending ? toEpochMillis(r.get("HanThanhToan")) : null;

            Map<String, Object> item = new LinkedHashMap<>();
            item.put("maDatCho", str(r.get("MaDatCho")));
            item.put("maVe", isPending ? null : str(r.get("MaVe")));
            item.put("maKH", str(r.get("MaKH")));
            item.put("maCB", str(r.get("MaCB")));
            item.put("soGhe", str(r.get("SoGhe")));
            item.put("hangGhe", str(r.get("HangGhe")));
            item.put("hanhKhach", str(r.get("TenHK")));
            item.put("cccd", str(r.get("CCCD")));
            item.put("ngaySinh", str(r.get("NgaySinh")));
            item.put("gioiTinh", str(r.get("GioiTinh")));
            item.put("tongTien", toDouble(r.get("TongTien")));
            item.put("phuongThuc", r.get("PhuongThuc") != null ? str(r.get("PhuongThuc")) : (isPending ? "CHO_CHUYEN_KHOAN" : "VNPAY_QR"));
            item.put("trangThai", uiStatus);
            item.put("expiresAt", expiresAt);
            item.put("ngayDat", formatVnDisplay(r.get("NgayDat")));
            list.add(item);
        }
        return ResponseEntity.ok(list);
    }

    /* ==================== 3. ĐẶT NHIỀU VÉ ĐỒNG BỘ XUỐNG TIDB CLOUD ==================== */
    @PostMapping("/bookings/batch")
    @Transactional
    @SuppressWarnings("unchecked")
    public ResponseEntity<?> createBatchBookings(@RequestBody Map<String, Object> payload, Authentication auth) {
        expireOverduePending();
        UserCtx user = resolveUser(auth);
        if (user == null) {
            return err(HttpStatus.UNAUTHORIZED, "Vui lòng đăng nhập tài khoản thật trước khi đặt vé!");
        }

        String maCB = str(payload.get("maCB"));
        boolean isPending = Boolean.TRUE.equals(payload.get("isPending"));
        String paymentMethod = str(payload.get("paymentMethod"));
        if (paymentMethod.isEmpty()) paymentMethod = "VNPAY_QR";
        String maGG = str(payload.get("maGG"));
        if (maGG.isEmpty() || !promoExists(maGG)) maGG = null;

        List<Map<String, Object>> items = (List<Map<String, Object>>) payload.get("items");
        if (maCB.isEmpty() || items == null || items.isEmpty()) {
            return err(HttpStatus.BAD_REQUEST, "Vui lòng chọn chuyến bay và ít nhất 1 ghế trống!");
        }

        Integer cbCnt = jdbc.queryForObject("SELECT COUNT(*) FROM CHUYEN_BAY WHERE MaCB = ?", Integer.class, maCB);
        if (cbCnt == null || cbCnt == 0) {
            return err(HttpStatus.NOT_FOUND, "Không tìm thấy chuyến bay " + maCB + " trong cơ sở dữ liệu!");
        }

        String maKH = ensureKhachHangExists(user);
        LocalDateTime nowVn = LocalDateTime.now(VN_ZONE);
        LocalDateTime expVn = nowVn.plusMinutes(15);
        long expMillis = expVn.atZone(VN_ZONE).toInstant().toEpochMilli();

        List<Map<String, Object>> created = new ArrayList<>();

        for (Map<String, Object> it : items) {
            String soGhe = str(it.get("soGhe")).toUpperCase(Locale.ROOT);
            String hoTen = str(it.get("hoTen"));
            String cccd = str(it.get("cccd"));
            String ngaySinhStr = str(it.get("ngaySinh"));
            if (ngaySinhStr.isEmpty()) ngaySinhStr = "2000-01-01";
            String gioiTinh = str(it.get("gioiTinh"));
            if (gioiTinh.isEmpty()) gioiTinh = "Nam";
            BigDecimal tongTien = new BigDecimal(String.valueOf(it.getOrDefault("tongTien", 0)));

            if (soGhe.isEmpty() || hoTen.isEmpty() || cccd.isEmpty()) {
                throw new IllegalArgumentException("Thiếu thông tin ghế hoặc hành khách!");
            }

            boolean isBiz = soGhe.startsWith("1");
            String maGhe = ensureSeatExists(maCB, soGhe, isBiz);

            String currentSeatStatus = jdbc.queryForObject(
                    "SELECT TrangThaiGhe FROM GHE_NGOI WHERE MaGhe = ?", String.class, maGhe);
            if (!"TRONG".equalsIgnoreCase(currentSeatStatus)) {
                throw new IllegalStateException("Ghế " + soGhe + " vừa có người khác đặt hoặc đang giữ, vui lòng chọn ghế khác!");
            }

            if (isPending) {
                jdbc.update("UPDATE GHE_NGOI SET TrangThaiGhe = 'DANG_GIU', HanGiuCho = ? WHERE MaGhe = ?",
                        expVn.format(SQL_DT), maGhe);
            } else {
                jdbc.update("UPDATE GHE_NGOI SET TrangThaiGhe = 'DA_DAT', HanGiuCho = NULL WHERE MaGhe = ?", maGhe);
            }

            String maHK = genId("HK", 6);
            LocalDate dob = parseDateOrDefault(ngaySinhStr);
            jdbc.update("INSERT INTO HANH_KHACH (MaHK, HoTen, NgaySinh, CCCD, GioiTinh) VALUES (?, ?, ?, ?, ?)",
                    maHK, hoTen, java.sql.Date.valueOf(dob), cccd, gioiTinh);

            String maDatCho = genId("SB", 6);
            String dcStatus = isPending ? "CHO_THANH_TOAN" : "DA_THANH_TOAN";
            jdbc.update("INSERT INTO DAT_CHO (MaDatCho, NgayDat, HanThanhToan, TongTien, TrangThai, MaKH, MaGG) VALUES (?, ?, ?, ?, ?, ?, ?)",
                    maDatCho, nowVn.format(SQL_DT), expVn.format(SQL_DT), tongTien, dcStatus, maKH, maGG);

            String maVe = genId("VE", 7);
            String veStatus = isPending ? "CHO_PHAT_HANH" : "DA_PHAT_HANH";
            String loaiVe = isBiz ? "THUONG_GIA" : "PHO_THONG";
            jdbc.update("INSERT INTO VE_MAY_BAY (MaVe, MaDatCho, MaCB, MaHK, MaGhe, LoaiVe, GiaVe, TrangThaiVe) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                    maVe, maDatCho, maCB, maHK, maGhe, loaiVe, tongTien, veStatus);

            if (!isPending) {
                String maTT = genId("TT", 7);
                jdbc.update("INSERT INTO THANH_TOAN (MaTT, MaDatCho, SoTien, NgayThanhToan, PhuongThuc, TrangThai) VALUES (?, ?, ?, ?, ?, 'THANH_CONG')",
                        maTT, maDatCho, tongTien, nowVn.format(SQL_DT), paymentMethod);
            }

            Map<String, Object> rec = new LinkedHashMap<>();
            rec.put("maDatCho", maDatCho);
            rec.put("maVe", isPending ? null : maVe);
            rec.put("maKH", maKH);
            rec.put("maCB", maCB);
            rec.put("soGhe", soGhe);
            rec.put("hangGhe", loaiVe);
            rec.put("hanhKhach", hoTen);
            rec.put("cccd", cccd);
            rec.put("ngaySinh", dob.toString());
            rec.put("gioiTinh", gioiTinh);
            rec.put("tongTien", tongTien.doubleValue());
            rec.put("phuongThuc", isPending ? "CHO_CHUYEN_KHOAN" : paymentMethod);
            rec.put("trangThai", dcStatus);
            rec.put("expiresAt", isPending ? expMillis : null);
            rec.put("ngayDat", nowVn.format(VN_DISPLAY));
            created.add(rec);
        }

        return ResponseEntity.ok(Map.of(
                "message", isPending ? "Đã giữ chỗ thành công trong 15 phút!" : "Thanh toán & phát hành vé thành công!",
                "bookings", created
        ));
    }

    /* ==================== 4. THANH TOÁN ĐƠN GIỮ CHỖ & HỦY QUÁ HẠN 15P ==================== */
    @PostMapping("/bookings/{maDatCho}/pay")
    @Transactional
    public ResponseEntity<?> payPendingBooking(@PathVariable String maDatCho,
                                               @RequestBody(required = false) Map<String, String> body,
                                               Authentication auth) {
        expireOverduePending();
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT MaDatCho, TongTien, TrangThai FROM DAT_CHO WHERE MaDatCho = ?", maDatCho);
        if (rows.isEmpty()) {
            return err(HttpStatus.NOT_FOUND, "Không tìm thấy mã đặt chỗ " + maDatCho + "!");
        }
        String status = str(rows.get(0).get("TrangThai"));
        if (!"CHO_THANH_TOAN".equalsIgnoreCase(status)) {
            return err(HttpStatus.BAD_REQUEST, "Đơn đặt chỗ đã hết hạn hoặc đã được thanh toán!");
        }

        BigDecimal tongTien = new BigDecimal(String.valueOf(rows.get(0).get("TongTien")));
        String method = (body != null && body.get("phuongThuc") != null && !body.get("phuongThuc").isBlank())
                ? body.get("phuongThuc") : "VNPAY_QR";
        LocalDateTime nowVn = LocalDateTime.now(VN_ZONE);

        jdbc.update("UPDATE DAT_CHO SET TrangThai = 'DA_THANH_TOAN' WHERE MaDatCho = ?", maDatCho);
        jdbc.update("UPDATE VE_MAY_BAY SET TrangThaiVe = 'DA_PHAT_HANH' WHERE MaDatCho = ?", maDatCho);
        jdbc.update("UPDATE GHE_NGOI SET TrangThaiGhe = 'DA_DAT', HanGiuCho = NULL " +
                    "WHERE MaGhe IN (SELECT MaGhe FROM VE_MAY_BAY WHERE MaDatCho = ?)", maDatCho);

        String maTT = genId("TT", 7);
        jdbc.update("INSERT INTO THANH_TOAN (MaTT, MaDatCho, SoTien, NgayThanhToan, PhuongThuc, TrangThai) VALUES (?, ?, ?, ?, ?, 'THANH_CONG')",
                maTT, maDatCho, tongTien, nowVn.format(SQL_DT), method);

        List<String> maVeList = jdbc.queryForList("SELECT MaVe FROM VE_MAY_BAY WHERE MaDatCho = ?", String.class, maDatCho);
        String maVe = maVeList.isEmpty() ? ("VE" + maDatCho) : maVeList.get(0);

        return ResponseEntity.ok(Map.of(
                "message", "Thanh toán thành công! Đã phát hành vé điện tử " + maVe,
                "maDatCho", maDatCho,
                "maVe", maVe,
                "trangThai", "DA_THANH_TOAN"
        ));
    }

    @PostMapping("/bookings/{maDatCho}/expire")
    @Transactional
    public ResponseEntity<?> expireBookingNow(@PathVariable String maDatCho, Authentication auth) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT MaDatCho, TrangThai FROM DAT_CHO WHERE MaDatCho = ?", maDatCho);
        if (rows.isEmpty()) {
            return err(HttpStatus.NOT_FOUND, "Không tìm thấy mã đặt chỗ " + maDatCho + "!");
        }
        String status = str(rows.get(0).get("TrangThai"));
        if ("DA_THANH_TOAN".equalsIgnoreCase(status)) {
            return err(HttpStatus.BAD_REQUEST, "Vé đã thanh toán thành công, không thể hủy quá hạn!");
        }

        jdbc.update("UPDATE DAT_CHO SET TrangThai = 'HET_HAN' WHERE MaDatCho = ?", maDatCho);
        jdbc.update("UPDATE VE_MAY_BAY SET TrangThaiVe = 'DA_HUY' WHERE MaDatCho = ?", maDatCho);
        jdbc.update("UPDATE GHE_NGOI SET TrangThaiGhe = 'TRONG', HanGiuCho = NULL " +
                    "WHERE MaGhe IN (SELECT MaGhe FROM VE_MAY_BAY WHERE MaDatCho = ?)", maDatCho);

        return ResponseEntity.ok(Map.of(
                "message", "Đã hủy đơn quá hạn và giải phóng ghế trống!",
                "maDatCho", maDatCho,
                "trangThai", "DA_HUY_QUA_HAN"
        ));
    }

    /* ==================== 5. GỬI ĐÁNH GIÁ CHUYẾN BAY (CÓ RÀNG BUỘC NGHIỆP VỤ) ==================== */
    @PostMapping("/reviews")
    @Transactional
    public ResponseEntity<?> createReview(@RequestBody Map<String, Object> payload, Authentication auth) {
        UserCtx user = resolveUser(auth);
        if (user == null) {
            return err(HttpStatus.UNAUTHORIZED, "Vui lòng đăng nhập để gửi đánh giá!");
        }

        String maCB = str(payload.get("maCB"));
        int soSao = toInt(payload.get("soSao"), 5);
        String noiDung = str(payload.get("noiDung"));
        if (maCB.isEmpty() || noiDung.isEmpty() || soSao < 1 || soSao > 5) {
            return err(HttpStatus.BAD_REQUEST, "Vui lòng chọn số sao (1-5) và nhập nội dung nhận xét!");
        }

        List<Map<String, Object>> flRows = jdbc.queryForList(
                "SELECT ThoiGianKhoiHanh FROM CHUYEN_BAY WHERE MaCB = ?", maCB);
        if (flRows.isEmpty()) {
            return err(HttpStatus.NOT_FOUND, "Không tìm thấy chuyến bay " + maCB + "!");
        }
        LocalDateTime depTime = toLocalDateTime(flRows.get(0).get("ThoiGianKhoiHanh"));
        if (depTime != null && LocalDateTime.now(VN_ZONE).isBefore(depTime)) {
            return err(HttpStatus.BAD_REQUEST, "Chỉ có thể đánh giá sau khi chuyến bay đã khởi hành!");
        }

        String maKH = ensureKhachHangExists(user);
        Integer paidCnt = jdbc.queryForObject(
                "SELECT COUNT(*) FROM DAT_CHO dc JOIN VE_MAY_BAY ve ON dc.MaDatCho = ve.MaDatCho " +
                "WHERE dc.MaKH = ? AND ve.MaCB = ? AND dc.TrangThai = 'DA_THANH_TOAN'",
                Integer.class, maKH, maCB);
        if (paidCnt == null || paidCnt == 0) {
            return err(HttpStatus.BAD_REQUEST, "Chỉ hành khách đã thanh toán vé trên chuyến bay này mới được đánh giá!");
        }

        Integer existingRev = jdbc.queryForObject(
                "SELECT COUNT(*) FROM DANH_GIA WHERE MaKH = ? AND MaCB = ?",
                Integer.class, maKH, maCB);
        if (existingRev != null && existingRev > 0) {
            return err(HttpStatus.BAD_REQUEST, "Bạn đã gửi đánh giá cho chuyến bay " + maCB + " rồi!");
        }

        LocalDateTime nowVn = LocalDateTime.now(VN_ZONE);
        jdbc.update("INSERT INTO DANH_GIA (MaKH, MaCB, SoSao, NoiDung, TrangThai, NgayTao) VALUES (?, ?, ?, ?, 'CONG_KHAI', ?)",
                maKH, maCB, soSao, noiDung, nowVn.format(SQL_DT));

        return ResponseEntity.ok(Map.of(
                "message", "Cảm ơn bạn đã gửi đánh giá chuyến bay!",
                "maCB", maCB,
                "soSao", soSao
        ));
    }

    /* ==================== 6. CẬP NHẬT HỒ SƠ CÁ NHÂN XUỐNG TIDB CLOUD ==================== */
    @PutMapping("/profile")
    @Transactional
    public ResponseEntity<?> updateProfile(@RequestBody Map<String, String> payload, Authentication auth) {
        UserCtx user = resolveUser(auth);
        if (user == null) {
            return err(HttpStatus.UNAUTHORIZED, "Vui lòng đăng nhập!");
        }
        String hoTen = str(payload.get("hoTen"));
        String sdt = str(payload.get("sdt"));
        String diaChi = str(payload.get("diaChi"));
        if (hoTen.isEmpty() || sdt.isEmpty()) {
            return err(HttpStatus.BAD_REQUEST, "Họ tên và số điện thoại không được để trống!");
        }
        String maKH = ensureKhachHangExists(user);
        jdbc.update("UPDATE KHACH_HANG SET HoTen = ?, SDT = ?, DiaChi = ? WHERE MaKH = ?",
                hoTen, sdt, diaChi, maKH);
        return ResponseEntity.ok(Map.of("message", "Đã cập nhật hồ sơ cá nhân lên máy chủ!", "maKH", maKH));
    }

    /* ==================== CÁC HÀM TIỆN ÍCH NỘI BỘ ==================== */
    private void expireOverduePending() {
        String nowTs = LocalDateTime.now(VN_ZONE).format(SQL_DT);
        List<String> expiredIds = jdbc.queryForList(
                "SELECT MaDatCho FROM DAT_CHO WHERE TrangThai = 'CHO_THANH_TOAN' AND HanThanhToan < ?",
                String.class, nowTs);
        for (String id : expiredIds) {
            jdbc.update("UPDATE DAT_CHO SET TrangThai = 'HET_HAN' WHERE MaDatCho = ?", id);
            jdbc.update("UPDATE VE_MAY_BAY SET TrangThaiVe = 'DA_HUY' WHERE MaDatCho = ?", id);
            jdbc.update("UPDATE GHE_NGOI SET TrangThaiGhe = 'TRONG', HanGiuCho = NULL " +
                        "WHERE MaGhe IN (SELECT MaGhe FROM VE_MAY_BAY WHERE MaDatCho = ?)", id);
        }
        jdbc.update("UPDATE GHE_NGOI SET TrangThaiGhe = 'TRONG', HanGiuCho = NULL " +
                    "WHERE TrangThaiGhe = 'DANG_GIU' AND HanGiuCho IS NOT NULL AND HanGiuCho < ?", nowTs);
    }

    private record UserCtx(String maTK, String email, String vaiTro, String maKH, String hoTen, String sdt) {}

    private UserCtx resolveUser(Authentication auth) {
        if (auth == null || auth.getName() == null || auth.getName().isBlank()) return null;
        String key = auth.getName().trim();
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT tk.MaTK, tk.Email, tk.VaiTro, kh.MaKH, kh.HoTen, kh.SDT " +
                "FROM TAI_KHOAN tk LEFT JOIN KHACH_HANG kh ON tk.MaTK = kh.MaTK " +
                "WHERE LOWER(tk.Email) = LOWER(?) OR tk.MaTK = ?", key, key);
        if (rows.isEmpty()) return null;
        Map<String, Object> r = rows.get(0);
        return new UserCtx(
                str(r.get("MaTK")),
                str(r.get("Email")),
                str(r.get("VaiTro")),
                r.get("MaKH") != null ? str(r.get("MaKH")) : null,
                r.get("HoTen") != null ? str(r.get("HoTen")) : str(r.get("Email")),
                r.get("SDT") != null ? str(r.get("SDT")) : ""
        );
    }

    private String ensureKhachHangExists(UserCtx user) {
        if (user.maKH != null && !user.maKH.isEmpty()) return user.maKH;
        String newMaKH = "KH" + user.maTK.replaceAll("[^0-9A-Za-z]", "");
        if (newMaKH.length() > 10) newMaKH = newMaKH.substring(0, 10);
        String phone = "09" + String.format("%08d", random.nextInt(100_000_000));
        jdbc.update("INSERT INTO KHACH_HANG (MaKH, HoTen, SDT, DiaChi, MaTK) VALUES (?, ?, ?, ?, ?)",
                newMaKH, user.hoTen, phone, "TP. Hồ Chí Minh", user.maTK);
        return newMaKH;
    }

    private String ensureSeatExists(String maCB, String soGhe, boolean isBiz) {
        List<String> existing = jdbc.queryForList(
                "SELECT MaGhe FROM GHE_NGOI WHERE MaCB = ? AND SoGhe = ?", String.class, maCB, soGhe);
        if (!existing.isEmpty()) return existing.get(0);

        String maGhe = maCB + "-" + soGhe;
        if (maGhe.length() > 15) maGhe = maGhe.substring(0, 15);
        String hangGhe = isBiz ? "THUONG_GIA" : "PHO_THONG";
        BigDecimal phuThu = isBiz ? new BigDecimal("800000") : BigDecimal.ZERO;
        jdbc.update("INSERT INTO GHE_NGOI (MaGhe, MaCB, SoGhe, HangGhe, PhuThu, TrangThaiGhe) VALUES (?, ?, ?, ?, ?, 'TRONG')",
                maGhe, maCB, soGhe, hangGhe, phuThu);
        return maGhe;
    }

    private boolean promoExists(String maGG) {
        Integer cnt = jdbc.queryForObject("SELECT COUNT(*) FROM MA_GIAM_GIA WHERE MaGG = ?", Integer.class, maGG);
        return cnt != null && cnt > 0;
    }

    private String genId(String prefix, int digits) {
        int bound = (int) Math.pow(10, digits);
        int base = bound / 10;
        return prefix + (base + random.nextInt(bound - base));
    }

    private LocalDate parseDateOrDefault(String s) {
        try { return LocalDate.parse(s); } catch (Exception e) { return LocalDate.of(2000, 1, 1); }
    }

    private LocalDateTime toLocalDateTime(Object val) {
        if (val instanceof Timestamp ts) return ts.toLocalDateTime();
        if (val instanceof LocalDateTime ldt) return ldt;
        if (val != null) {
            try { return LocalDateTime.parse(val.toString().replace(" ", "T")); } catch (Exception ignored) {}
        }
        return null;
    }

    private String formatIsoMinute(Object val) {
        LocalDateTime ldt = toLocalDateTime(val);
        return ldt != null ? ldt.format(ISO_MINUTE) : str(val);
    }

    private String formatVnDisplay(Object val) {
        LocalDateTime ldt = toLocalDateTime(val);
        return ldt != null ? ldt.format(VN_DISPLAY) : str(val);
    }

    private Long toEpochMillis(Object val) {
        LocalDateTime ldt = toLocalDateTime(val);
        return ldt != null ? ldt.atZone(VN_ZONE).toInstant().toEpochMilli() : null;
    }

    private String str(Object o) { return o == null ? "" : String.valueOf(o).trim(); }
    private double toDouble(Object o) { return o == null ? 0.0 : Double.parseDouble(String.valueOf(o)); }
    private int toInt(Object o, int def) {
        try { return o == null ? def : Integer.parseInt(String.valueOf(o)); } catch (Exception e) { return def; }
    }

    private ResponseEntity<Map<String, String>> err(HttpStatus status, String msg) {
        return ResponseEntity.status(status).body(Map.of("error", msg, "message", msg));
    }
}
