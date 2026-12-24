/**
 * =========================================================================
 * TỆP API.JS — TẦNG GIAO TIẾP DỮ LIỆU CỦA SKYBOOK (FRONTEND -> BACKEND)
 * Nhiệm vụ:
 *  1. Quản lý chế độ chạy: Giả lập LocalStorage (tắt 8080) hoặc Spring Boot thật (bật 8080).
 *  2. Lưu trữ & đính kèm mã xác thực JWT (Bearer Token) vào mỗi request gửi lên Server.
 *  3. Ghi lại lịch sử gọi API (Request/Response) để hiển thị ở ngăn kéo Soi JWT/JSON.
 * =========================================================================
 */
const SkyBookAPI = (() => {
    // Sau khi deploy Spring Boot lên Render, dán link Render vào CLOUD_API_URL bên dưới:
    const CLOUD_API_URL = "https://skybook-backend-ujbv.onrender.com/api";
    const IS_LOCAL = ["localhost", "127.0.0.1", ""].includes(window.location.hostname) || window.location.protocol === "file:";
    const BASE_URL = IS_LOCAL ? "http://localhost:8080/api" : CLOUD_API_URL;
    const STORAGE_KEY = "SKYBOOK_DB_V3";
    let useRealBackend = !IS_LOCAL && !CLOUD_API_URL.includes("skybook-backend.onrender.com");
    let jwtToken = null;
    const apiLogs = [];
    const pendingOtps = {};

    /* ---------------------------------------------------------------------
       PHẦN 1: KHỞI TẠO DỮ LIỆU MẪU BAN ĐẦU (KHI CHƯA BẬT BACKEND 8080)
       --------------------------------------------------------------------- */
    function initSeedData() {
        const existing = localStorage.getItem(STORAGE_KEY);
        if (existing) return JSON.parse(existing);

        const seed = {
            accounts: [
                { maTK: "TK001", email: "duc.hv@skybook.vn", password: "123456", hoTen: "Hồ Văn Đức", sdt: "0901234567", diaChi: "Quận 8, TP. Hồ Chí Minh", maKH: "KH001", vaiTro: "KHACH_HANG", trangThai: "HOAT_DONG" },
                { maTK: "TK002", email: "hotro@skybook.vn", password: "123456", hoTen: "Nhân viên CSKH", sdt: "0908889999", diaChi: "TP. Hồ Chí Minh", maKH: "NV001", vaiTro: "NHAN_VIEN", trangThai: "HOAT_DONG" },
                { maTK: "TK003", email: "admin@skybook.vn", password: "123456", hoTen: "Quản trị viên SkyBook", sdt: "0909998888", diaChi: "TP. Hồ Chí Minh", maKH: "AD001", vaiTro: "QUAN_TRI", trangThai: "HOAT_DONG" }
            ],
            airlines: { VNA: "Vietnam Airlines", VJC: "Vietjet Air", VTA: "Vietravel Airlines" },
            airports: { SGN: "TP. Hồ Chí Minh (SGN)", HAN: "Hà Nội (HAN)", DAD: "Đà Nẵng (DAD)", PQC: "Phú Quốc (PQC)" },
            flights: [
                { maCB: "VN210", maHang: "VNA", maSBDi: "SGN", maSBDen: "HAN", thoiGianKhoiHanh: "2026-12-15T08:00", thoiGianHaCanh: "2026-12-15T10:10", giaVe: 1850000, trangThai: "DUNG_GIO" },
                { maCB: "VJ124", maHang: "VJC", maSBDi: "SGN", maSBDen: "HAN", thoiGianKhoiHanh: "2026-12-15T13:30", thoiGianHaCanh: "2026-12-15T15:40", giaVe: 1290000, trangThai: "DUNG_GIO" },
                { maCB: "VU102", maHang: "VTA", maSBDi: "SGN", maSBDen: "DAD", thoiGianKhoiHanh: "2026-12-15T09:15", thoiGianHaCanh: "2026-12-15T10:40", giaVe: 1150000, trangThai: "DUNG_GIO" },
                { maCB: "VN1821", maHang: "VNA", maSBDi: "SGN", maSBDen: "PQC", thoiGianKhoiHanh: "2026-12-15T14:20", thoiGianHaCanh: "2026-12-15T15:25", giaVe: 980000, trangThai: "DUNG_GIO" }
            ],
            occupiedSeats: { VN210: ["1A", "3A", "3C", "4D"], VJ124: ["2B", "5A"], VU102: ["1D", "6F"], VN1821: ["4A"] },
            promos: [
                { maGG: "SKY500", tenMa: "Ưu đãi thành viên 500K", loaiGiam: "TIEN_MAT", giaTriGiam: 500000, ngayHetHan: "2026-12-31" },
                { maGG: "BAYVUI20", tenMa: "Giảm 20% vé nội địa", loaiGiam: "PHAN_TRAM", giaTriGiam: 20, ngayHetHan: "2026-12-31" },
                { maGG: "TET2025", tenMa: "Khuyến mãi Tết (Hết hạn)", loaiGiam: "TIEN_MAT", giaTriGiam: 300000, ngayHetHan: "2025-02-15" }
            ],
            bookings: [
                {
                    maDatCho: "SB889911", maVe: "VE2026001", maKH: "KH001", maCB: "VN210", soGhe: "3A", hangGhe: "PHO_THONG",
                    hanhKhach: "Hồ Văn Đức", cccd: "079205001234", tongTien: 1850000, phuongThuc: "VNPAY_QR",
                    trangThai: "DA_THANH_TOAN", expiresAt: null, ngayDat: "2026-11-20 10:15"
                }
            ],
            changeRequests: [
                {
                    maDoiTra: "DT001", maVe: "VE2026001", maDatCho: "SB889911", maCB: "VN210", soGhe: "3A",
                    loaiYeuCau: "DOI_VE", lyDo: "Thay đổi lịch công tác sang chuyến chiều", soTienHoan: 0, trangThai: "CHO_XU_LY"
                }
            ],
            reviews: [
                { maDG: 1, maKH: "KH001", maCB: "VN210", soSao: 5, noiDung: "Chuyến bay đúng giờ, đặt vé trên SkyBook rất nhanh.", trangThai: "CONG_KHAI" }
            ],
            logs: [
                { time: "2026-11-30 09:00:00", actor: "SYSTEM", action: "INIT_DB", detail: "Khởi tạo cơ sở dữ liệu SkyBook" }
            ]
        };
        localStorage.setItem(STORAGE_KEY, JSON.stringify(seed));
        return seed;
    }

    function getDB() { return initSeedData(); }
    function saveDB(db) { localStorage.setItem(STORAGE_KEY, JSON.stringify(db)); }

    /* ---------------------------------------------------------------------
       PHẦN 2: KIỂM TRA MẬT KHẨU MẠNH & XỬ LÝ TOKEN JWT + NHẬT KÝ API
       --------------------------------------------------------------------- */
    function isStrongPassword(pwd) {
        if (!pwd || pwd.length < 8) return false;
        const hasLetter = /[A-Za-zÀ-ỹ]/.test(pwd);
        const hasDigit = /[0-9]/.test(pwd);
        const hasSpecial = /[^A-Za-z0-9\s]/.test(pwd);
        return hasLetter && hasDigit && hasSpecial;
    }

    function createJwtToken(user) {
        const encode = (obj) => btoa(unescape(encodeURIComponent(JSON.stringify(obj))))
            .replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
        const header = { alg: "HS256", typ: "JWT" };
        const now = Math.floor(Date.now() / 1000);
        const payload = { sub: user.email, maTK: user.maTK, maKH: user.maKH, role: user.vaiTro, iat: now, exp: now + 86400 };
        const signature = encode({ sig: "SkyBookSTU2026_" + user.maTK });
        return `${encode(header)}.${encode(payload)}.${signature}`;
    }

    function decodeJwtPayload(token) {
        if (!token) return null;
        try {
            const base64 = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
            return JSON.parse(decodeURIComponent(escape(atob(base64))));
        } catch (e) { return null; }
    }

    function pushLog(method, endpoint, requestBody, responseBody) {
        const safeReq = requestBody ? { ...requestBody } : null;
        if (safeReq && safeReq.password) safeReq.password = "********";
        apiLogs.unshift({
            timestamp: new Date().toLocaleTimeString("vi-VN"),
            method, endpoint,
            authorization: jwtToken ? `Bearer ${jwtToken.slice(0, 24)}...` : "None (Public)",
            request: safeReq, response: responseBody
        });
        if (apiLogs.length > 15) apiLogs.pop();
    }

    /* ---------------------------------------------------------------------
       PHẦN 3: HÀM GỬI YÊU CẦU API CHUNG (DÙNG CHUNG CHO TOÀN BỘ TRANG WEB)
       - Nếu bật 'Kết nối Spring Boot thật (8080)': gọi fetch() tới localhost:8080/api
       - Nếu tắt: xử lý trực tiếp trên dữ liệu mẫu trong trình duyệt (LocalStorage)
       --------------------------------------------------------------------- */
    async function request(method, endpoint, body = null) {
        if (useRealBackend) {
            const headers = { "Content-Type": "application/json" };
            if (jwtToken) headers["Authorization"] = `Bearer ${jwtToken}`;
            let res;
            try {
                res = await fetch(`${BASE_URL}${endpoint}`, { method, headers, body: body ? JSON.stringify(body) : null });
            } catch (netErr) {
                throw new Error(`Không thể kết nối tới máy chủ Backend (${BASE_URL}). Nếu Render đang ngủ, hãy chờ khoảng 40 giây rồi thử lại!`);
            }
            const raw = await res.text();
            let data = {};
            try { data = raw ? JSON.parse(raw) : {}; } catch (e) { data = { error: raw || ("Lỗi HTTP " + res.status) }; }
            pushLog(method, endpoint, body, data);
            if (!res.ok) throw new Error(data.message || data.error || "Lỗi xử lý từ máy chủ Spring Boot");
            const tok = data.accessToken || data.token;
            if (tok) {
                jwtToken = tok;
                if (!data.user) {
                    data.user = {
                        maTK: data.maTK,
                        maKH: data.maKH || "KH001",
                        email: data.email,
                        hoTen: data.hoTen || data.email,
                        vaiTro: data.vaiTro,
                        sdt: data.sdt || "0901234567"
                    };
                }
            }
            return data;
        }

        const db = getDB();
        let response = {};

        if (endpoint === "/auth/login" && method === "POST") {
            const loginId = (body.email || "").trim().toLowerCase();
            const acc = db.accounts.find(a => a.email.toLowerCase() === loginId || a.hoTen.toLowerCase() === loginId);
            if (!acc || (body.password !== undefined && acc.password !== body.password)) {
                throw new Error("Bạn đã nhập sai tài khoản hoặc mật khẩu, xin nhập lại!");
            }
            if (acc.trangThai === "KHOA" || acc.trangThai === "BI_KHOA") {
                throw new Error("Tài khoản của bạn đang bị khóa, vui lòng liên hệ quản trị viên!");
            }
            jwtToken = createJwtToken(acc);
            response = { tokenType: "Bearer", accessToken: jwtToken, user: acc };
        } else if (endpoint === "/auth/register" && method === "POST") {
            const hoTen = (body.hoTen || "").trim();
            const email = (body.email || "").trim().toLowerCase();
            const sdt = (body.sdt || "").trim();
            const password = body.password || "";

            if (db.accounts.some(a => a.hoTen.trim().toLowerCase() === hoTen.toLowerCase())) {
                throw new Error("Tên này đã tồn tại trong hệ thống, vui lòng nhập tên khác!");
            }
            if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
                throw new Error("Định dạng email không hợp lệ!");
            }
            if (db.accounts.some(a => a.email.toLowerCase() === email)) {
                throw new Error("Email này đã tồn tại trong hệ thống, vui lòng dùng email khác!");
            }
            if (!/^0[35789][0-9]{8}$/.test(sdt)) {
                throw new Error("Số điện thoại không hợp lệ (cần đủ 10 số, bắt đầu bằng 03, 05, 07, 08 hoặc 09)!");
            }
            if (db.accounts.some(a => a.sdt === sdt)) {
                throw new Error("Số điện thoại này đã được đăng ký cho tài khoản khác!");
            }
            if (!isStrongPassword(password)) {
                throw new Error("Mật khẩu chưa đủ mạnh! Phải có ít nhất 8 ký tự, bao gồm chữ cái, chữ số và ký tự đặc biệt.");
            }

            const otp = String(Math.floor(100000 + Math.random() * 900000));
            pendingOtps[email] = {
                otp,
                expiresAt: Date.now() + 5 * 60 * 1000,
                data: { hoTen, email, sdt, password }
            };
            response = {
                message: "Đã khởi tạo mã OTP xác thực",
                realEmailSent: false,
                otpDemo: otp,
                email
            };
        } else if (endpoint === "/auth/verify-otp" && method === "POST") {
            const email = (body.email || "").trim().toLowerCase();
            const otpInput = (body.otp || "").trim();
            const record = pendingOtps[email];
            if (!record) throw new Error("Phiên xác thực OTP không tồn tại, vui lòng đăng ký lại!");
            if (Date.now() > record.expiresAt) {
                delete pendingOtps[email];
                throw new Error("Mã OTP đã hết hạn (quá 5 phút), vui lòng bấm gửi lại mã!");
            }
            if (record.otp !== otpInput) {
                throw new Error("Mã OTP không chính xác, vui lòng kiểm tra lại!");
            }

            const newAcc = {
                maTK: "TK" + String(db.accounts.length + 1).padStart(3, "0"),
                maKH: "KH" + String(db.accounts.length + 1).padStart(3, "0"),
                email: record.data.email,
                password: record.data.password,
                hoTen: record.data.hoTen,
                sdt: record.data.sdt,
                diaChi: "TP. Hồ Chí Minh",
                vaiTro: "KHACH_HANG",
                trangThai: "HOAT_DONG"
            };
            db.accounts.push(newAcc);
            saveDB(db);
            delete pendingOtps[email];

            jwtToken = createJwtToken(newAcc);
            response = { message: "Xác thực OTP thành công", tokenType: "Bearer", accessToken: jwtToken, user: newAcc };
        } else if (endpoint === "/auth/forgot-password" && method === "POST") {
            const email = (body.email || "").trim().toLowerCase();
            const acc = db.accounts.find(a => a.email.toLowerCase() === email);
            if (!acc) throw new Error("Không tìm thấy tài khoản nào gắn với email này!");
            if (acc.trangThai === "KHOA" || acc.trangThai === "BI_KHOA") {
                throw new Error("Tài khoản đang bị khóa, vui lòng liên hệ quản trị viên!");
            }
            const otp = String(Math.floor(100000 + Math.random() * 900000));
            pendingOtps["reset:" + email] = { otp, expiresAt: Date.now() + 5 * 60 * 1000 };
            response = { message: "Đã tạo mã OTP đặt lại mật khẩu: " + otp, otpDemo: otp, demoOtp: otp, email };
        } else if (endpoint === "/auth/reset-password" && method === "POST") {
            const email = (body.email || "").trim().toLowerCase();
            const otpInput = (body.otp || "").trim();
            const newPassword = body.newPassword || "";
            const rec = pendingOtps["reset:" + email];
            if (!rec) throw new Error("Phiên đặt lại mật khẩu không tồn tại, vui lòng gửi lại mã OTP!");
            if (Date.now() > rec.expiresAt) {
                delete pendingOtps["reset:" + email];
                throw new Error("Mã OTP đã hết hạn (quá 5 phút), vui lòng gửi lại mã mới!");
            }
            if (rec.otp !== otpInput) throw new Error("Mã OTP không chính xác, vui lòng kiểm tra lại!");
            if (!isStrongPassword(newPassword)) {
                throw new Error("Mật khẩu mới chưa đủ mạnh! Cần tối thiểu 8 ký tự gồm chữ cái, chữ số và ký tự đặc biệt.");
            }
            const acc = db.accounts.find(a => a.email.toLowerCase() === email);
            if (!acc) throw new Error("Không tìm thấy tài khoản!");
            acc.password = newPassword;
            saveDB(db);
            delete pendingOtps["reset:" + email];
            response = { message: "Đặt lại mật khẩu thành công! Bạn có thể đăng nhập bằng mật khẩu mới." };
        } else if (endpoint === "/auth/change-password" && method === "POST") {
            const email = (body.email || "").trim().toLowerCase();
            const oldPassword = body.oldPassword || "";
            const newPassword = body.newPassword || "";
            const acc = db.accounts.find(a => a.email.toLowerCase() === email);
            if (!acc) throw new Error("Không tìm thấy tài khoản!");
            if (acc.password !== oldPassword) throw new Error("Mật khẩu hiện tại không chính xác!");
            if (oldPassword === newPassword) throw new Error("Mật khẩu mới phải khác mật khẩu hiện tại!");
            if (!isStrongPassword(newPassword)) {
                throw new Error("Mật khẩu mới chưa đủ mạnh! Cần tối thiểu 8 ký tự gồm chữ cái, chữ số và ký tự đặc biệt.");
            }
            acc.password = newPassword;
            saveDB(db);
            response = { message: "Đổi mật khẩu thành công!" };
        } else if (endpoint.startsWith("/flights") && method === "GET") {
            response = db.flights;
        } else {
            response = { status: "OK", endpoint, timestamp: new Date().toISOString() };
        }

        pushLog(method, endpoint, body, response);
        return response;
    }

    /* ---------------------------------------------------------------------
       PHẦN 4: XUẤT CÁC HÀM CÔNG KHAI ĐỂ TỆP APP.JS GỌI SỬ DỤNG
       --------------------------------------------------------------------- */
    return {
        getDB, saveDB, request, pushLog, createJwtToken, decodeJwtPayload, isStrongPassword,
        isRealBackend: () => useRealBackend,
        setToken: (t) => { jwtToken = t; },
        getToken: () => jwtToken,
        getLogs: () => apiLogs,
        setRealBackend: (flag) => { useRealBackend = flag; }
    };
})();
