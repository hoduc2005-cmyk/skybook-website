const App = (() => {
    let currentUser = null;
    let currentView = "search";
    let selectedFlight = null;
    let selectedSeats = [];
    let passengerDrafts = {};
    let appliedPromo = null;
    let lastPublicSyncAt = 0;
    let lastBookingsSyncAt = 0;
    let syncInFlight = false;

    function isRealAuthed() {
        const tok = SkyBookAPI.getToken();
        if (!SkyBookAPI.isRealBackend() || !tok) return false;
        const sig = String(tok).split(".")[2] || "";
        return !sig.startsWith("eyJzaWci");
    }

    async function syncPublicFromBackend(force = false) {
        if (!SkyBookAPI.isRealBackend()) return false;
        const now = Date.now();
        if (!force && (now - lastPublicSyncAt < 3000)) return false;
        lastPublicSyncAt = now;
        try {
            const data = await SkyBookAPI.request("GET", "/sync/public");
            if (!data || !Array.isArray(data.flights)) return false;
            const db = SkyBookAPI.getDB();
            db.flights = data.flights;
            if (data.occupiedSeats) db.occupiedSeats = data.occupiedSeats;
            if (Array.isArray(data.promos) && data.promos.length) db.promos = data.promos;
            if (Array.isArray(data.reviews)) db.reviews = data.reviews;
            SkyBookAPI.saveDB(db);
            if (currentView === "search") filterAndRenderFlights();
            if (currentView === "booking" && selectedFlight) {
                selectedFlight = db.flights.find(f => f.maCB === selectedFlight.maCB) || selectedFlight;
                renderSeatMap();
            }
            refreshInspector();
            return true;
        } catch (err) {
            console.warn("Chưa đồng bộ được dữ liệu công khai từ Render:", err.message);
            return false;
        }
    }

    async function syncBookingsFromBackend(force = false) {
        if (!isRealAuthed() || syncInFlight) return false;
        const now = Date.now();
        if (!force && (now - lastBookingsSyncAt < 2500)) return false;
        lastBookingsSyncAt = now;
        syncInFlight = true;
        try {
            const list = await SkyBookAPI.request("GET", "/sync/bookings");
            if (!Array.isArray(list)) return false;
            const db = SkyBookAPI.getDB();
            db.bookings = list;
            SkyBookAPI.saveDB(db);
            refreshInspector();
            return true;
        } catch (err) {
            console.warn("Chưa đồng bộ được danh sách đặt chỗ:", err.message);
            return false;
        } finally {
            syncInFlight = false;
        }
    }
    let appliedSearchFilter = { from: "SGN", to: "", date: "", airline: "ALL" };
    let holdSecondsLeft = 900;
    let holdInterval = null;
    let expiryCheckInterval = null;

    const PHU_THU_THUONG_GIA = 800000;
    const dinhDangTien = (v) => Number(v || 0).toLocaleString("vi-VN") + " đ";

    function showToast(msg, isError = false) {
        const container = document.getElementById("toastContainer");
        if (!container) return;
        const item = document.createElement("div");
        item.className = "thong-bao-noi" + (isError ? " thong-bao-loi" : "");
        item.textContent = msg;
        container.appendChild(item);
        setTimeout(() => item.remove(), 4200);
    }

    function addSystemLog(action, detail) {
        const db = SkyBookAPI.getDB();
        if (!db.logs) db.logs = [];
        const actor = currentUser ? `${currentUser.vaiTro}:${currentUser.email}` : "GUEST";
        db.logs.unshift({
            time: new Date().toLocaleString("vi-VN"),
            actor,
            action,
            detail
        });
        if (db.logs.length > 40) db.logs.pop();
        SkyBookAPI.saveDB(db);
    }

    function formatStatusBadge(st) {
        const map = {
            DA_THANH_TOAN: ["Đã thanh toán", "trang-thai-hoat-dong"],
            CHO_THANH_TOAN: ["Chờ thanh toán (15p)", "trang-thai-cho-xu-ly"],
            DA_HUY_QUA_HAN: ["Hủy quá hạn 15p", "trang-thai-bi-khoa-hoac-huy"],
            DA_HUY: ["Đã hủy / Hoàn tiền", "trang-thai-bi-khoa-hoac-huy"],
            CHO_XU_LY: ["Chờ xử lý", "trang-thai-cho-xu-ly"],
            DA_DUYET: ["Đã duyệt", "trang-thai-hoat-dong"],
            TU_CHOI: ["Từ chối", "trang-thai-bi-khoa-hoac-huy"],
            HOAT_DONG: ["Hoạt động", "trang-thai-hoat-dong"],
            KHOA: ["Đang khóa", "trang-thai-bi-khoa-hoac-huy"],
            BI_KHOA: ["Đang khóa", "trang-thai-bi-khoa-hoac-huy"],
            CONG_KHAI: ["Công khai", "trang-thai-hoat-dong"],
            DA_AN: ["Đã ẩn", "trang-thai-cho-xu-ly"]
        };
        const [label, cls] = map[st] || [st, "trang-thai-mac-dinh"];
        return `<span class="nhan-trang-thai ${cls}">${label}</span>`;
    }

    function syncRolePills() {
        const activeRole = currentUser ? currentUser.vaiTro : "GUEST";
        document.querySelectorAll(".nut-vai-tro").forEach(btn => {
            btn.classList.toggle("dang-chon", btn.dataset.role === activeRole);
            if (btn.dataset.role === "KHACH_HANG") {
                btn.textContent = (currentUser && currentUser.vaiTro === "KHACH_HANG")
                    ? "Khách hàng (" + currentUser.hoTen + ")"
                    : "Khách hàng (Hồ Văn Đức)";
            }
        });
    }

    function toggleApiBackend(isReal) {
        SkyBookAPI.setRealBackend(Boolean(isReal));
        const cb = document.getElementById("toggleRealApi");
        if (cb) cb.checked = Boolean(isReal);
        showToast(isReal
            ? "Đã bật kết nối Spring Boot thật (localhost:8080)"
            : "Đã chuyển sang chế độ độc lập trên trình duyệt");
        refreshInspector();
    }

    function toggleBackendMode(isReal) {
        toggleApiBackend(isReal);
    }

    function navigate(viewName) {
        const target = document.getElementById("view-" + viewName);
        if (!target) return;

        if (viewName === "my-tickets" && !currentUser) {
            showToast("Vui lòng đăng nhập để xem vé và hồ sơ cá nhân!", true);
            openAuthModal("login");
            return;
        }
        if (viewName === "support" && (!currentUser || !["NHAN_VIEN", "QUAN_TRI"].includes(currentUser.vaiTro))) {
            showToast("Chức năng này chỉ dành cho Nhân viên hỗ trợ hoặc Quản trị viên!", true);
            return;
        }
        if (viewName === "admin" && (!currentUser || currentUser.vaiTro !== "QUAN_TRI")) {
            showToast("Chức năng này chỉ dành cho Quản trị viên!", true);
            return;
        }

        if (currentView === "booking" && viewName !== "booking") {
            stopHoldTimer();
        }

        currentView = viewName;
        document.querySelectorAll(".man-hinh").forEach(sec => sec.classList.remove("dang-hien"));
        target.classList.add("dang-hien");

        renderHeader();
        if (viewName === "search") filterAndRenderFlights();
        if (viewName === "my-tickets") renderMyTickets();
        if (viewName === "support") renderSupportDashboard();
        if (viewName === "admin") renderAdminDashboard();
        window.scrollTo({ top: 0, behavior: "smooth" });
    }

    function renderHeader() {
        syncRolePills();
        const nav = document.getElementById("mainNav");
        if (nav) {
            const items = [{ id: "search", label: "Tìm chuyến bay" }];
            if (currentUser) {
                items.push({ id: "my-tickets", label: "Vé của tôi & Hồ sơ" });
                if (["NHAN_VIEN", "QUAN_TRI"].includes(currentUser.vaiTro)) {
                    items.push({ id: "support", label: "Nhân viên hỗ trợ" });
                }
                if (currentUser.vaiTro === "QUAN_TRI") {
                    items.push({ id: "admin", label: "Quản trị viên" });
                }
            }
            nav.innerHTML = items.map(it =>
                `<button type="button" class="nut-menu ${currentView === it.id ? "dang-chon" : ""}" onclick="App.navigate('${it.id}')">${it.label}</button>`
            ).join("");
        }

        const authZone = document.getElementById("authZone");
        if (authZone) {
            if (!currentUser) {
                authZone.innerHTML = `
                    <button class="nut nut-vien" onclick="App.openAuthModal('login')">Đăng nhập</button>
                    <button class="nut nut-chinh" onclick="App.openAuthModal('register')">Đăng ký</button>`;
            } else {
                const roleLabel = { KHACH_HANG: "Khách hàng", NHAN_VIEN: "Nhân viên hỗ trợ", QUAN_TRI: "Quản trị viên" }[currentUser.vaiTro] || currentUser.vaiTro;
                authZone.innerHTML = `
                    <span class="nhan-trang-thai trang-thai-mac-dinh">${roleLabel}</span>
                    <strong class="mau-chu-ten-nguoi-dung">${currentUser.hoTen}</strong>
                    <button class="nut nut-vien nut-nho" onclick="App.logout()">Đăng xuất</button>`;
            }
        }
    }

    async function switchDemoRole(role) {
        if (role === "GUEST") {
            logout();
            return;
        }
        const creds = {
            KHACH_HANG: ["duc.hv@skybook.vn", "123456"],
            NHAN_VIEN: ["hotro@skybook.vn", "123456"],
            QUAN_TRI: ["admin@skybook.vn", "123456"]
        }[role];
        if (!creds) return;

        try {
            const res = await SkyBookAPI.request("POST", "/auth/login", { email: creds[0], password: creds[1] });
            currentUser = res.user;
        } catch (err) {
            const db = SkyBookAPI.getDB();
            const localAcc = db.accounts.find(a => a.email === creds[0]) || db.accounts.find(a => a.vaiTro === role);
            if (!localAcc) {
                showToast(err.message || "Không thể chuyển vai trò!", true);
                return;
            }
            SkyBookAPI.setToken(SkyBookAPI.createJwtToken(localAcc));
            currentUser = localAcc;
            showToast(`Đang dùng phiên demo nội bộ cho vai trò ${localAcc.hoTen}`);
        }

        refreshInspector();
        const targetView = role === "QUAN_TRI" ? "admin" : role === "NHAN_VIEN" ? "support" : "my-tickets";
        navigate(targetView);
        showToast(`Đã chuyển sang vai trò: ${currentUser.hoTen}`);
    }

    /* ==================== PHẦN 1: ĐĂNG NHẬP, ĐĂNG KÝ & XÁC THỰC OTP ==================== */
    function togglePasswordVisibility(inputId, btn) {
        const input = document.getElementById(inputId);
        if (!input) return;
        const show = input.type === "password";
        input.type = show ? "text" : "password";
        btn.textContent = show ? "🙈" : "👁";
        btn.title = show ? "Ẩn mật khẩu" : "Hiện mật khẩu";
    }

    function checkPasswordStrengthUI() {
        const pwd = document.getElementById("regPass")?.value || "";
        const rules = {
            len: pwd.length >= 8,
            letter: /[A-Za-zÀ-ỹ]/.test(pwd),
            digit: /[0-9]/.test(pwd),
            special: /[^A-Za-z0-9\s]/.test(pwd)
        };
        Object.keys(rules).forEach(k => {
            const el = document.getElementById("pwd-rule-" + k);
            if (el) {
                el.classList.toggle("dat-chuan", rules[k]);
                el.textContent = (rules[k] ? "✓ " : "✗ ") + el.dataset.label;
            }
        });
    }

    function setAuthAlert(msg, isInfo = false) {
        const box = document.getElementById("authAlertBox");
        if (!box) return;
        if (!msg) {
            box.classList.add("an");
            box.textContent = "";
            return;
        }
        box.className = "canh-bao-hop-thoai" + (isInfo ? " canh-bao-thong-tin" : "");
        box.textContent = msg;
    }

    function openAuthModal(mode) {
        const title = document.getElementById("authModalTitle");
        const body = document.getElementById("authModalBody");
        if (!title || !body) return;

        if (mode === "login") {
            title.textContent = "Đăng nhập hệ thống SkyBook";
            body.innerHTML = `
                <div id="authAlertBox" class="canh-bao-hop-thoai an"></div>
                <form onsubmit="App.submitLogin(event)">
                    <div class="nhom-nhap-lieu">
                        <label>Email hoặc Tên tài khoản *</label>
                        <input type="text" id="loginEmail" value="duc.hv@skybook.vn" placeholder="Nhập email hoặc tên tài khoản..." required>
                    </div>
                    <div class="nhom-nhap-lieu">
                        <label>Mật khẩu *</label>
                        <div class="khung-mat-khau">
                            <input type="password" id="loginPass" value="123456" placeholder="Nhập mật khẩu..." required>
                            <button type="button" class="nut-hien-mat-khau" title="Hiện mật khẩu" onclick="App.togglePasswordVisibility('loginPass', this)">👁</button>
                        </div>
                    </div>
                    <div style="text-align:right;margin:-4px 0 10px;">
                        <a href="#" onclick="event.preventDefault(); App.openForgotPasswordModal()" style="font-size:13px;color:#2563eb;text-decoration:none;font-weight:500;">Quên mật khẩu?</a>
                    </div>
                    <button type="submit" class="nut nut-chinh nut-rong-100">Đăng nhập</button>
                    <p class="cach-tren-12 mau-chu-ghi-chu-dang-nhap" style="text-align:center;font-size:13px">
                        Chưa có tài khoản? <a href="#" onclick="App.openAuthModal('register');return false;">Đăng ký ngay</a>
                    </p>
                </form>`;
        } else {
            title.textContent = "Đăng ký tài khoản mới & Xác thực OTP";
            body.innerHTML = `
                <div id="authAlertBox" class="canh-bao-hop-thoai an"></div>
                <form onsubmit="App.submitRegister(event)">
                    <div class="nhom-nhap-lieu">
                        <label>Họ và tên (Không trùng tài khoản đã có) *</label>
                        <input type="text" id="regName" placeholder="Ví dụ: Nguyễn Văn An" required>
                    </div>
                    <div class="nhom-nhap-lieu">
                        <label>Email nhận mã OTP thực *</label>
                        <input type="email" id="regEmail" placeholder="Ví dụ: tenban@gmail.com" required>
                    </div>
                    <div class="nhom-nhap-lieu">
                        <label>Số điện thoại (10 số) *</label>
                        <input type="text" id="regPhone" placeholder="Ví dụ: 0912345678" required>
                    </div>
                    <div class="nhom-nhap-lieu">
                        <label>Mật khẩu mạnh *</label>
                        <div class="khung-mat-khau">
                            <input type="password" id="regPass" placeholder="Nhập mật khẩu..." oninput="App.checkPasswordStrengthUI()" required>
                            <button type="button" class="nut-hien-mat-khau" title="Hiện mật khẩu" onclick="App.togglePasswordVisibility('regPass', this)">👁</button>
                        </div>
                        <div class="quy-tac-mat-khau">
                            <span id="pwd-rule-len" class="muc-quy-tac-mat-khau" data-label="Tối thiểu 8 ký tự">✗ Tối thiểu 8 ký tự</span>
                            <span id="pwd-rule-letter" class="muc-quy-tac-mat-khau" data-label="Có chữ cái">✗ Có chữ cái</span>
                            <span id="pwd-rule-digit" class="muc-quy-tac-mat-khau" data-label="Có chữ số">✗ Có chữ số</span>
                            <span id="pwd-rule-special" class="muc-quy-tac-mat-khau" data-label="Có ký tự đặc biệt">✗ Có ký tự đặc biệt</span>
                        </div>
                    </div>
                    <div class="nhom-nhap-lieu">
                        <label>Xác nhận mật khẩu *</label>
                        <div class="khung-mat-khau">
                            <input type="password" id="regConfirmPass" placeholder="Nhập lại mật khẩu..." required>
                            <button type="button" class="nut-hien-mat-khau" title="Hiện mật khẩu" onclick="App.togglePasswordVisibility('regConfirmPass', this)">👁</button>
                        </div>
                    </div>
                    <button type="submit" class="nut nut-chinh nut-rong-100">Gửi mã OTP về Email</button>
                    <p class="cach-tren-12 mau-chu-ghi-chu-dang-nhap" style="text-align:center;font-size:13px">
                        Đã có tài khoản? <a href="#" onclick="App.openAuthModal('login');return false;">Đăng nhập</a>
                    </p>
                </form>`;
        }
        document.getElementById("authModal").classList.remove("an");
    }

    async function submitLogin(e) {
        e.preventDefault();
        setAuthAlert("");
        try {
            const res = await SkyBookAPI.request("POST", "/auth/login", {
                email: document.getElementById("loginEmail").value,
                password: document.getElementById("loginPass").value
            });
            currentUser = res.user;
            closeModal("authModal");
            addSystemLog("LOGIN", `Đăng nhập thành công: ${currentUser.email}`);
            refreshInspector();
            if (currentUser.vaiTro === "QUAN_TRI") navigate("admin");
            else if (currentUser.vaiTro === "NHAN_VIEN") navigate("support");
            else {
                renderHeader();
                if (currentView === "my-tickets") renderMyTickets();
            }
            showToast(`Đăng nhập thành công! Xin chào ${currentUser.hoTen}.`);
        } catch (err) {
            const msg = err.message || "Bạn đã nhập sai tài khoản hoặc mật khẩu, xin nhập lại!";
            setAuthAlert(msg);
            showToast(msg, true);
        }
    }

    async function submitRegister(e) {
        e.preventDefault();
        setAuthAlert("");
        const hoTen = document.getElementById("regName").value.trim();
        const email = document.getElementById("regEmail").value.trim();
        const sdt = document.getElementById("regPhone").value.trim();
        const password = document.getElementById("regPass").value;
        const confirmPass = document.getElementById("regConfirmPass").value;

        if (!SkyBookAPI.isStrongPassword(password)) {
            const errStr = "Mật khẩu chưa đủ mạnh! Cần tối thiểu 8 ký tự gồm chữ cái, chữ số và ký tự đặc biệt.";
            setAuthAlert(errStr);
            showToast(errStr, true);
            return;
        }
        if (password !== confirmPass) {
            const errStr = "Mật khẩu xác nhận không khớp, vui lòng nhập lại!";
            setAuthAlert(errStr);
            showToast(errStr, true);
            return;
        }

        try {
            const res = await SkyBookAPI.request("POST", "/auth/register", { hoTen, email, sdt, password });
            const isReal = SkyBookAPI.isRealBackend();
            document.getElementById("authModalBody").innerHTML = `
                <div id="authAlertBox" class="canh-bao-hop-thoai canh-bao-thong-tin">
                    ${isReal
                        ? `Mã OTP 6 số đã được gửi tới hộp thư email thực <strong>${email}</strong>. Vui lòng mở Gmail của bạn để lấy mã!`
                        : `Đang chạy chế độ độc lập (chưa bật Spring Boot 8080). Mã OTP kiểm thử tạm thời: <strong>${res.otpDemo}</strong>`}
                </div>
                <div class="nhom-nhap-lieu">
                    <label>Nhập mã OTP 6 số (Hiệu lực 5 phút) *</label>
                    <input type="text" id="otpVerifyInput" maxlength="6" placeholder="Nhập 6 chữ số OTP..." value="${isReal ? "" : (res.otpDemo || "")}" required>
                </div>
                <button class="nut nut-xanh-la nut-rong-100" onclick="App.confirmOtp('${email}')">Xác nhận OTP & Kích hoạt tài khoản</button>
                <button type="button" class="nut nut-vien nut-rong-100 cach-tren-12" onclick="App.openAuthModal('register')">Quay lại sửa thông tin</button>`;
            refreshInspector();
            showToast(res && res.demoOtp ? res.message : (isReal ? `Đã gửi mã OTP về email ${email}!` : "Đã tạo mã OTP xác thực!"));
        } catch (err) {
            setAuthAlert(err.message);
            showToast(err.message, true);
        }
    }

    async function confirmOtp(email) {
        setAuthAlert("");
        const otp = (document.getElementById("otpVerifyInput")?.value || "").trim();
        if (otp.length !== 6) {
            setAuthAlert("Vui lòng nhập đầy đủ mã OTP gồm 6 chữ số!");
            return;
        }
        try {
            const res = await SkyBookAPI.request("POST", "/auth/verify-otp", { email, otp });
            currentUser = res.user;
            closeModal("authModal");
            addSystemLog("REGISTER_OTP", `Kích hoạt tài khoản mới qua OTP: ${email}`);
            renderHeader();
            refreshInspector();
            showToast(`Xác thực OTP thành công! Chào mừng ${currentUser.hoTen} đến với SkyBook.`);
        } catch (err) {
            setAuthAlert(err.message);
            showToast(err.message, true);
        }
    }

    function logout() {
        currentUser = null;
        SkyBookAPI.setToken(null);
        stopHoldTimer();
        refreshInspector();
        navigate("search");
        showToast("Đã chuyển về chế độ Khách truy cập.");
    }

    function closeModal(id) {
        const el = document.getElementById(id);
        if (el) el.classList.add("an");
    }

    function openForgotPasswordModal() {
        const loginInput = document.getElementById("loginEmail");
        const prefill = loginInput ? loginInput.value.trim() : "";
        closeModal("authModal");

        const titleEl = document.getElementById("actionModalTitle");
        const bodyEl = document.getElementById("actionModalBody");
        if (!titleEl || !bodyEl) return;
        titleEl.textContent = "Quên mật khẩu — Xác thực OTP";
        bodyEl.innerHTML = `
            <form onsubmit="App.submitForgotPassword(event)">
                <div class="nhom-nhap-lieu">
                    <label>Nhập Email đã đăng ký tài khoản *</label>
                    <input type="email" id="forgotEmailInput" value="${prefill.includes("@") ? prefill : ""}" placeholder="Ví dụ: duc.hv@skybook.vn" required>
                </div>
                <button type="submit" class="nut nut-chinh nut-rong-100">Gửi mã OTP đặt lại mật khẩu</button>
                <button type="button" class="nut nut-vien nut-rong-100 cach-tren-12" onclick="App.closeModal('actionModal'); App.openAuthModal('login')">Quay lại đăng nhập</button>
            </form>`;
        document.getElementById("actionModal").classList.remove("an");
    }

    async function submitForgotPassword(e) {
        if (e && e.preventDefault) e.preventDefault();
        const email = (document.getElementById("forgotEmailInput")?.value || "").trim().toLowerCase();
        if (!email) {
            showToast("Vui lòng nhập email tài khoản!", true);
            return;
        }
        try {
            const res = await SkyBookAPI.request("POST", "/auth/forgot-password", { email });
            const otpVal = (res && (res.demoOtp || res.otpDemo)) ? (res.demoOtp || res.otpDemo) : "";
            const bodyEl = document.getElementById("actionModalBody");
            if (bodyEl) {
                bodyEl.innerHTML = `
                    <div style="padding:10px 12px;background:#eff6ff;border:1px solid #93c5fd;border-radius:8px;margin-bottom:12px;font-size:13.5px;color:#1e40af;">
                        ${res && res.message ? res.message : `Đã gửi mã OTP tới ${email}`}
                    </div>
                    <form onsubmit="App.submitResetPassword(event, '${email}')">
                        <div class="nhom-nhap-lieu">
                            <label>Mã OTP 6 số (Hiệu lực 5 phút) *</label>
                            <input type="text" id="resetOtpInput" maxlength="6" value="${otpVal}" placeholder="Nhập 6 chữ số OTP..." required>
                        </div>
                        <div class="nhom-nhap-lieu">
                            <label>Mật khẩu mới (tối thiểu 8 ký tự, chữ, số, ký tự đặc biệt) *</label>
                            <div class="khung-mat-khau">
                                <input type="password" id="resetNewPass" placeholder="Nhập mật khẩu mới..." required>
                                <button type="button" class="nut-hien-mat-khau" title="Hiện mật khẩu" onclick="App.togglePasswordVisibility('resetNewPass', this)">👁</button>
                            </div>
                        </div>
                        <div class="nhom-nhap-lieu">
                            <label>Xác nhận mật khẩu mới *</label>
                            <div class="khung-mat-khau">
                                <input type="password" id="resetConfirmPass" placeholder="Nhập lại mật khẩu mới..." required>
                                <button type="button" class="nut-hien-mat-khau" title="Hiện mật khẩu" onclick="App.togglePasswordVisibility('resetConfirmPass', this)">👁</button>
                            </div>
                        </div>
                        <button type="submit" class="nut nut-chinh nut-rong-100">Xác nhận đặt lại mật khẩu</button>
                    </form>`;
            }
            refreshInspector();
            showToast(res && res.message ? res.message : `Đã gửi mã OTP tới ${email}!`);
        } catch (err) {
            showToast(err.message || "Không thể gửi mã OTP đặt lại mật khẩu!", true);
        }
    }

    async function submitResetPassword(e, email) {
        if (e && e.preventDefault) e.preventDefault();
        const otp = (document.getElementById("resetOtpInput")?.value || "").trim();
        const newPassword = document.getElementById("resetNewPass")?.value || "";
        const confirmPass = document.getElementById("resetConfirmPass")?.value || "";
        if (newPassword !== confirmPass) {
            showToast("Mật khẩu xác nhận không khớp!", true);
            return;
        }
        if (!SkyBookAPI.isStrongPassword(newPassword)) {
            showToast("Mật khẩu mới chưa đủ mạnh! Cần tối thiểu 8 ký tự gồm chữ cái, chữ số và ký tự đặc biệt.", true);
            return;
        }
        try {
            const res = await SkyBookAPI.request("POST", "/auth/reset-password", { email, otp, newPassword });
            addSystemLog("RESET_PASSWORD", `Đặt lại mật khẩu thành công cho ${email}`);
            refreshInspector();
            closeModal("actionModal");
            showToast(res && res.message ? res.message : "Đặt lại mật khẩu thành công!");
            openAuthModal("login");
        } catch (err) {
            showToast(err.message || "Đặt lại mật khẩu thất bại!", true);
        }
    }

    async function handleChangePassword(e) {
        if (e && e.preventDefault) e.preventDefault();
        if (!currentUser) return;
        const oldPassword = document.getElementById("oldPassInput")?.value || "";
        const newPassword = document.getElementById("newPassInput")?.value || "";
        const confirmPass = document.getElementById("confirmNewPassInput")?.value || "";
        if (newPassword !== confirmPass) {
            showToast("Mật khẩu xác nhận không khớp!", true);
            return;
        }
        if (!SkyBookAPI.isStrongPassword(newPassword)) {
            showToast("Mật khẩu mới chưa đủ mạnh! Cần tối thiểu 8 ký tự gồm chữ cái, chữ số và ký tự đặc biệt.", true);
            return;
        }
        try {
            const res = await SkyBookAPI.request("POST", "/auth/change-password", {
                email: currentUser.email,
                oldPassword,
                newPassword
            });
            const form = document.getElementById("changePasswordForm");
            if (form) form.reset();
            addSystemLog("CHANGE_PASSWORD", `Đổi mật khẩu tài khoản ${currentUser.email}`);
            refreshInspector();
            showToast(res && res.message ? res.message : "Đổi mật khẩu thành công!");
        } catch (err) {
            showToast(err.message || "Đổi mật khẩu thất bại!", true);
        }
    }

    /* ==================== 1. TÌM CHUYẾN BAY ==================== */
    function handleSearchFlights(e) {
        if (e && e.preventDefault) e.preventDefault();
        appliedSearchFilter = {
            from: document.getElementById("fromAirport")?.value || "",
            to: document.getElementById("toAirport")?.value || "",
            date: document.getElementById("flightDate")?.value || "",
            airline: document.getElementById("airlineFilter")?.value || "ALL"
        };
        const count = filterAndRenderFlights();
        showToast(
            count > 0 ? `Đã tìm thấy ${count} chuyến bay phù hợp!` : "Không tìm thấy chuyến bay phù hợp với điều kiện lọc.",
            count === 0
        );
    }

    function getTicketBgStyle(maSBDen) {
        const map = { HAN: "images/ticket-han.png", DAD: "images/ticket-dad.png", PQC: "images/ticket-pqc.png", SGN: "images/ticket-sgn.png" };
        const img = map[maSBDen] || "images/banner.png";
        const prefix = "../";
        return `--anh-nen-ve: url('${prefix}${img}')`;
    }

    function filterAndRenderFlights() {
        const listEl = document.getElementById("flightList");
        const titleEl = document.getElementById("flightResultTitle");
        if (!listEl) return 0;

        const db = SkyBookAPI.getDB();
        const { from, to, date, airline } = appliedSearchFilter;
        const sortBy = document.getElementById("sortFlights")?.value || "PRICE_ASC";

        let list = db.flights.filter(f =>
            (!from || f.maSBDi === from) &&
            (!to || f.maSBDen === to) &&
            (!date || (f.thoiGianKhoiHanh || "").startsWith(date)) &&
            (airline === "ALL" || f.maHang === airline)
        );

        if (sortBy === "PRICE_ASC") list.sort((a, b) => a.giaVe - b.giaVe);
        else if (sortBy === "PRICE_DESC") list.sort((a, b) => b.giaVe - a.giaVe);
        else if (sortBy === "TIME_ASC") list.sort((a, b) => a.thoiGianKhoiHanh.localeCompare(b.thoiGianKhoiHanh));

        if (titleEl) {
            titleEl.textContent = `Danh sách chuyến bay khai thác (${list.length} chuyến)`;
        }

        if (!list.length) {
            listEl.innerHTML = `<div class="the-noi-dung"><p class="mau-chu-khong-co-chuyen-bay">Không tìm thấy chuyến bay phù hợp với điều kiện lọc. Hãy thử chọn "Tất cả điểm đến" hoặc đổi ngày khởi hành rồi bấm "Tìm chuyến bay".</p></div>`;
            return 0;
        }

        listEl.innerHTML = list.map(f => {
            const occupiedCount = (db.occupiedSeats[f.maCB] || []).length;
            const remain = Math.max(0, 24 - occupiedCount);
            const gioDi = (f.thoiGianKhoiHanh || "").split("T")[1] || f.thoiGianKhoiHanh;
            const gioDen = (f.thoiGianHaCanh || "").split("T")[1] || f.thoiGianHaCanh;
            const ngayDi = (f.thoiGianKhoiHanh || "").split("T")[0] || "";
            const flightReviews = (db.reviews || []).filter(r => r.maCB === f.maCB && r.trangThai !== "BI_AN");
            const avgStar = flightReviews.length
                ? (flightReviews.reduce((sum, r) => sum + Number(r.soSao || 0), 0) / flightReviews.length).toFixed(1)
                : null;
            return `
                <div class="the-chuyen-bay co-anh-nen" style="${getTicketBgStyle(f.maSBDen)}">
                    <div>
                        <span class="nhan-hang-bay">${db.airlines[f.maHang] || f.maHang}</span>
                        <div><strong>${f.maCB}</strong> • <small>Ngày ${ngayDi}</small></div>
                        <small>Còn ${remain}/24 ghế trống</small>
                        <div style="margin-top:4px;font-size:12.5px;color:#d97706;">
                            ${avgStar ? `★ ${avgStar}/5 (${flightReviews.length} đánh giá)` : `<span style="color:#64748b;">Chưa có đánh giá</span>`}
                        </div>
                    </div>
                    <div class="tuyen-bay">
                        <div>
                            <strong>${gioDi}</strong>
                            <div><small>${db.airports[f.maSBDi] || f.maSBDi}</small></div>
                        </div>
                        <div class="duong-noi-tuyen">Bay thẳng ✈</div>
                        <div>
                            <strong>${gioDen}</strong>
                            <div><small>${db.airports[f.maSBDen] || f.maSBDen}</small></div>
                        </div>
                    </div>
                    <div class="khung-gia-ve">
                        <span class="mau-chu-gia-ve">${dinhDangTien(f.giaVe)}</span>
                        <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end;">
                            <button type="button" class="nut nut-vien nut-nho" onclick="App.viewFlightReviews('${f.maCB}')">Xem đánh giá (${flightReviews.length})</button>
                            <button class="nut nut-chinh" onclick="App.startBooking('${f.maCB}')">Chọn chuyến & Đặt ghế</button>
                        </div>
                    </div>
                </div>`;
        }).join("");
        return list.length;
    }

    function viewFlightReviews(maCB) {
        const db = SkyBookAPI.getDB();
        const fl = db.flights.find(f => f.maCB === maCB);
        const reviews = (db.reviews || []).filter(r => r.maCB === maCB && r.trangThai !== "BI_AN");
        const avg = reviews.length
            ? (reviews.reduce((sum, r) => sum + Number(r.soSao || 0), 0) / reviews.length).toFixed(1)
            : null;
        const titleEl = document.getElementById("actionModalTitle");
        const bodyEl = document.getElementById("actionModalBody");
        if (!titleEl || !bodyEl) return;

        titleEl.textContent = `Đánh giá chuyến bay ${maCB}${fl ? ` (${fl.maSBDi} ➔ ${fl.maSBDen})` : ""}`;
        const summaryHtml = reviews.length
            ? `<div style="padding:10px 12px;background:#fffbeb;border:1px solid #fcd34d;border-radius:8px;margin-bottom:12px;display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                    <strong style="color:#b45309;font-size:15px;">★ ${avg} / 5.0</strong>
                    <span style="font-size:13px;color:#92400e;">Tổng cộng ${reviews.length} đánh giá từ khách hàng</span>
               </div>`
            : "";

        const itemsHtml = reviews.length
            ? reviews.map(r => {
                const acc = (db.accounts || []).find(a => a.maKH === r.maKH || a.maTK === r.maKH);
                const author = r.tenKH || (acc ? acc.hoTen : (r.maKH || "Khách hàng"));
                const sNum = Math.min(5, Math.max(1, Number(r.soSao || 5)));
                const stars = "★".repeat(sNum) + "☆".repeat(5 - sNum);
                return `
                    <div style="padding:10px 12px;border:1px solid #e2e8f0;border-radius:8px;margin-bottom:8px;background:#f8fafc;">
                        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;gap:8px;">
                            <strong>${author}</strong>
                            <span style="color:#f59e0b;letter-spacing:1px;">${stars}</span>
                        </div>
                        <div style="font-size:14px;color:#334155;">${r.noiDung || ""}</div>
                        ${r.ngayDG ? `<div style="font-size:12px;color:#94a3b8;margin-top:4px;">${r.ngayDG}</div>` : ""}
                    </div>`;
            }).join("")
            : `<p style="text-align:center;color:#64748b;padding:16px 0;">Chưa có đánh giá nào cho chuyến bay này. Khách hàng đã thanh toán vé có thể gửi đánh giá trong mục <strong>Vé của tôi</strong>.</p>`;

        bodyEl.innerHTML = summaryHtml + `<div style="max-height:340px;overflow-y:auto;">${itemsHtml}</div>`;
        document.getElementById("actionModal").classList.remove("an");
    }

    /* ==================== 2. CHỌN GHẾ & THANH TOÁN ==================== */
    function stopHoldTimer() {
        if (holdInterval) {
            clearInterval(holdInterval);
            holdInterval = null;
        }
        const banner = document.getElementById("seatHoldBanner");
        if (banner) banner.classList.add("an");
    }

    function updateCountdownDisplay() {
        const el = document.getElementById("timerCountdown");
        if (!el) return;
        const m = String(Math.floor(holdSecondsLeft / 60)).padStart(2, "0");
        const s = String(holdSecondsLeft % 60).padStart(2, "0");
        el.textContent = `${m}:${s}`;
    }

    function formatRemainingTime(expiresAt) {
        if (!expiresAt) return "15:00";
        const diffMs = Math.max(0, Number(expiresAt) - Date.now());
        const totalSec = Math.ceil(diffMs / 1000);
        const m = String(Math.floor(totalSec / 60)).padStart(2, "0");
        const s = String(totalSec % 60).padStart(2, "0");
        return `${m}:${s}`;
    }

    function updatePendingCountdowns() {
        const els = document.querySelectorAll("[data-pending-countdown]");
        if (!els.length) return;
        let hasExpired = false;
        els.forEach(el => {
            const exp = Number(el.getAttribute("data-expires-at") || 0);
            if (!exp) return;
            const diffMs = exp - Date.now();
            if (diffMs <= 0) {
                el.textContent = "00:00";
                hasExpired = true;
            } else {
                el.textContent = formatRemainingTime(exp);
            }
        });
        if (hasExpired) {
            checkExpiredBookings();
            if (currentView === "my-tickets") renderMyTickets();
            if (currentView === "support") renderSupportDashboard();
        }
    }

    function startHoldTimer(seconds = 900) {
        stopHoldTimer();
        holdSecondsLeft = seconds;
        const banner = document.getElementById("seatHoldBanner");
        if (banner) banner.classList.remove("an");
        updateCountdownDisplay();

        holdInterval = setInterval(() => {
            holdSecondsLeft -= 1;
            updateCountdownDisplay();
            if (holdSecondsLeft <= 0) {
                stopHoldTimer();
                const released = selectedSeats.join(", ");
                selectedSeats = [];
                showToast(`Đã hết thời gian giữ ghế${released ? " " + released : ""}! Hệ thống tự động nhả ghế về trạng thái trống.`, true);
                navigate("search");
            }
        }, 1000);
    }

    function simulateTimerExpire() {
        if (!selectedFlight || !selectedSeats.length) return;
        startHoldTimer(3);
        showToast("Đã rút ngắn thời gian giữ ghế xuống còn 3 giây để kiểm thử tự động nhả ghế!");
    }

    function startBooking(maCB) {
        if (!currentUser) {
            showToast("Vui lòng đăng nhập tài khoản trước khi chọn ghế và đặt vé!", true);
            openAuthModal("login");
            return;
        }
        const db = SkyBookAPI.getDB();
        selectedFlight = db.flights.find(f => f.maCB === maCB);
        if (!selectedFlight) return;

        selectedSeats = [];
        passengerDrafts = {};
        appliedPromo = null;

        const promoInput = document.getElementById("promoCodeInput");
        const promoMsg = document.getElementById("promoMessage");
        if (promoInput) promoInput.value = "";
        if (promoMsg) { promoMsg.textContent = ""; promoMsg.className = "chu-thich-nho"; }

        const summary = document.getElementById("selectedFlightSummary");
        if (summary) {
            summary.innerHTML = `
                <div><strong>${db.airlines[selectedFlight.maHang] || selectedFlight.maHang} — ${selectedFlight.maCB}</strong></div>
                <div>Hành trình: <strong>${db.airports[selectedFlight.maSBDi] || selectedFlight.maSBDi}</strong> ➔ <strong>${db.airports[selectedFlight.maSBDen] || selectedFlight.maSBDen}</strong></div>
                <div>Khởi hành: ${(selectedFlight.thoiGianKhoiHanh || "").replace("T", " ")} | Giá gốc: <strong>${dinhDangTien(selectedFlight.giaVe)}</strong></div>`;
        }

        renderSeatMap();
        renderPassengerForms();
        updatePriceBreakdown();
        stopHoldTimer();
        navigate("booking");
        syncPublicFromBackend(true);
    }

    function renderSeatMap() {
        const container = document.getElementById("seatMapContainer");
        if (!container || !selectedFlight) return;
        const db = SkyBookAPI.getDB();
        const occupied = db.occupiedSeats[selectedFlight.maCB] || [];
        let html = "";
        [1, 2, 3, 4].forEach(row => {
            ["A", "B", "C", "LOI_DI", "D", "E", "F"].forEach(col => {
                if (col === "LOI_DI") {
                    html += `<div class="loi-di">${row}</div>`;
                    return;
                }
                const code = `${row}${col}`;
                const isOccupied = occupied.includes(code);
                const isBiz = row === 1;
                const isSelected = selectedSeats.includes(code);
                const classes = [
                    "nut-ghe-ngoi",
                    isOccupied ? "ghe-da-dat" : "ghe-trong",
                    isBiz ? "ghe-thuong-gia" : "",
                    isSelected ? "ghe-dang-chon" : ""
                ].filter(Boolean).join(" ");
                html += `<button type="button" class="${classes}" ${isOccupied ? "disabled" : ""} onclick="App.selectSeat('${code}')">${code}</button>`;
            });
        });
        container.innerHTML = html;
    }

    function capturePassengerDrafts() {
        selectedSeats.forEach(seat => {
            const nameEl = document.getElementById(`paxName_${seat}`);
            const cccdEl = document.getElementById(`paxCccd_${seat}`);
            const dobEl = document.getElementById(`paxDob_${seat}`);
            const genderEl = document.getElementById(`paxGender_${seat}`);
            if (nameEl || cccdEl) {
                passengerDrafts[seat] = {
                    hoTen: nameEl ? nameEl.value : "",
                    cccd: cccdEl ? cccdEl.value : "",
                    dob: dobEl ? dobEl.value : "",
                    gender: genderEl ? genderEl.value : "Nam"
                };
            }
        });
    }

    function renderPassengerForms() {
        const container = document.getElementById("passengerFormsContainer");
        if (!container) return;
        if (!selectedSeats.length) {
            container.innerHTML = `
                <div style="padding:12px;border:1px dashed #cbd5e1;border-radius:8px;background:#f8fafc;color:#64748b;font-size:13.5px;margin-bottom:12px;">
                    Vui lòng chọn ít nhất 1 ghế trên sơ đồ khoang máy bay bên trái để hiện biểu mẫu nhập thông tin hành khách cho từng vé.
                </div>`;
            return;
        }
        container.innerHTML = selectedSeats.map((seat, idx) => {
            const isBiz = seat.startsWith("1");
            const existing = passengerDrafts[seat];
            const defName = existing ? existing.hoTen : (idx === 0 && currentUser && currentUser.hoTen ? currentUser.hoTen : "");
            const defCccd = existing ? existing.cccd : (idx === 0 && currentUser && currentUser.email === "duc.hv@skybook.vn" ? "079205001234" : "");
            const defDob = existing ? existing.dob : (idx === 0 ? "2005-06-21" : "2000-01-01");
            const defGender = existing ? existing.gender : "Nam";
            return `
                <div style="padding:12px;border:1px solid #e2e8f0;border-radius:10px;background:#f8fafc;margin-bottom:12px;">
                    <div style="font-weight:600;color:#1e293b;margin-bottom:8px;font-size:14px;">
                        Hành khách ${idx + 1} — Ghế <span style="color:#2563eb;">${seat}</span> (${isBiz ? "Thương gia" : "Phổ thông"})
                    </div>
                    <div class="hang-nhap-lieu">
                        <div class="nhom-nhap-lieu">
                            <label>Họ tên hành khách *</label>
                            <input type="text" id="paxName_${seat}" value="${defName.replace(/"/g, "&quot;")}" placeholder="Nhập họ tên hành khách ${idx + 1}..." required>
                        </div>
                        <div class="nhom-nhap-lieu">
                            <label>Số CCCD / Hộ chiếu *</label>
                            <input type="text" id="paxCccd_${seat}" value="${defCccd.replace(/"/g, "&quot;")}" placeholder="Nhập số CCCD / Hộ chiếu..." required>
                        </div>
                    </div>
                    <div class="hang-nhap-lieu">
                        <div class="nhom-nhap-lieu">
                            <label>Ngày sinh *</label>
                            <input type="date" id="paxDob_${seat}" value="${defDob}" required>
                        </div>
                        <div class="nhom-nhap-lieu">
                            <label>Giới tính</label>
                            <select id="paxGender_${seat}">
                                <option value="Nam" ${defGender === "Nam" ? "selected" : ""}>Nam</option>
                                <option value="Nữ" ${defGender === "Nữ" ? "selected" : ""}>Nữ</option>
                            </select>
                        </div>
                    </div>
                </div>`;
        }).join("");
    }

    function selectSeat(code) {
        capturePassengerDrafts();
        const idx = selectedSeats.indexOf(code);
        if (idx >= 0) {
            selectedSeats.splice(idx, 1);
        } else {
            selectedSeats.push(code);
        }
        renderSeatMap();
        renderPassengerForms();
        updatePriceBreakdown();
        if (selectedSeats.length > 0) {
            if (!holdInterval) startHoldTimer(900);
        } else {
            stopHoldTimer();
        }
    }

    function computeBookingAmounts() {
        if (!selectedFlight || !selectedSeats.length) {
            return { count: 0, bizCount: 0, base: 0, surcharge: 0, discount: 0, total: 0 };
        }
        const count = selectedSeats.length;
        const bizCount = selectedSeats.filter(s => s.startsWith("1")).length;
        const base = selectedFlight.giaVe * count;
        const surcharge = bizCount * PHU_THU_THUONG_GIA;
        const subtotal = base + surcharge;
        let discount = 0;
        if (appliedPromo) {
            discount = appliedPromo.loaiGiam === "PHAN_TRAM"
                ? Math.round(subtotal * appliedPromo.giaTriGiam / 100)
                : appliedPromo.giaTriGiam;
        }
        discount = Math.min(subtotal, Math.max(0, discount));
        const total = Math.max(0, subtotal - discount);
        return { count, bizCount, base, surcharge, discount, total };
    }

    function updatePriceBreakdown() {
        const box = document.getElementById("priceBreakdown");
        if (!box || !selectedFlight) return;
        if (!selectedSeats.length) {
            box.innerHTML = `<p class="mau-chu-nhac-chon-ghe">Vui lòng chọn ít nhất 1 ghế trống trên sơ đồ khoang máy bay để tính tổng tiền (bấm nhiều ghế để đặt nhiều vé cùng lúc).</p>`;
            return;
        }
        const { count, bizCount, base, surcharge, discount, total } = computeBookingAmounts();
        const seatLabels = selectedSeats.map(s => `${s} (${s.startsWith("1") ? "Thương gia" : "Phổ thông"})`).join(", ");
        box.innerHTML = `
            <div class="dong-gia"><span>Ghế đã chọn (${count} vé):</span><strong>${seatLabels}</strong></div>
            <div class="dong-gia"><span>Giá vé cơ bản (${count} × ${dinhDangTien(selectedFlight.giaVe)}):</span><span>${dinhDangTien(base)}</span></div>
            ${surcharge ? `<div class="dong-gia"><span>Phụ thu hạng Thương gia (${bizCount} ghế):</span><span>+${dinhDangTien(surcharge)}</span></div>` : ""}
            ${discount ? `<div class="dong-gia mau-chu-tien-giam-gia"><span>Giảm giá (${appliedPromo.maGG}):</span><span>-${dinhDangTien(discount)}</span></div>` : ""}
            <div class="dong-gia tong-cong"><span>Tổng thanh toán (${count} vé):</span><span>${dinhDangTien(total)}</span></div>`;
    }

    function applyPromoCode() {
        const code = (document.getElementById("promoCodeInput")?.value || "").trim().toUpperCase();
        const msgEl = document.getElementById("promoMessage");
        if (!code) {
            appliedPromo = null;
            if (msgEl) { msgEl.textContent = "Vui lòng nhập mã khuyến mãi."; msgEl.className = "chu-thich-nho mau-chu-thong-bao-ma-giam-loi"; }
            updatePriceBreakdown();
            return;
        }
        const promo = SkyBookAPI.getDB().promos.find(p => p.maGG.toUpperCase() === code);
        const today = new Date().toISOString().slice(0, 10);
        if (!promo) {
            appliedPromo = null;
            if (msgEl) { msgEl.textContent = `Mã "${code}" không tồn tại!`; msgEl.className = "chu-thich-nho mau-chu-thong-bao-ma-giam-loi"; }
            showToast(`Mã giảm giá "${code}" không tồn tại!`, true);
        } else if (promo.ngayHetHan < today) {
            appliedPromo = null;
            if (msgEl) { msgEl.textContent = `Mã "${code}" đã hết hạn từ ngày ${promo.ngayHetHan}!`; msgEl.className = "chu-thich-nho mau-chu-thong-bao-ma-giam-loi"; }
            showToast(`Mã "${code}" đã hết hạn!`, true);
        } else {
            appliedPromo = promo;
            if (msgEl) { msgEl.textContent = `Đã áp dụng: ${promo.tenMa}`; msgEl.className = "chu-thich-nho mau-chu-thong-bao-ma-giam-hop-le"; }
            showToast(`Áp dụng thành công mã ${code}!`);
        }
        updatePriceBreakdown();
    }

    async function saveNewBooking(isPending) {
        if (!currentUser) {
            showToast("Vui lòng đăng nhập trước khi đặt vé!", true);
            openAuthModal("login");
            return;
        }
        if (!selectedFlight || !selectedSeats.length) {
            showToast("Vui lòng chọn ít nhất 1 ghế trống trên sơ đồ trước khi tiếp tục!", true);
            return;
        }
        capturePassengerDrafts();
        const passengersBySeat = {};
        for (const seatCode of selectedSeats) {
            const p = passengerDrafts[seatCode] || {};
            const hoTen = (p.hoTen || "").trim();
            const cccd = (p.cccd || "").trim();
            const dob = (p.dob || "").trim();
            const gender = p.gender || "Nam";
            if (!hoTen || !cccd) {
                showToast(`Vui lòng nhập đầy đủ Họ tên và CCCD cho hành khách ở ghế ${seatCode}!`, true);
                document.getElementById(!hoTen ? `paxName_${seatCode}` : `paxCccd_${seatCode}`)?.focus();
                return;
            }
            passengersBySeat[seatCode] = { hoTen, cccd, dob, gender };
        }

        const { discount, total } = computeBookingAmounts();
        const method = document.getElementById("paymentMethod")?.value || "VNPAY_QR";
        const seatsToBook = [...selectedSeats];
        const batchItems = [];
        let remainingDiscount = discount;

        seatsToBook.forEach((seatCode, idx) => {
            const pax = passengersBySeat[seatCode];
            const isBiz = seatCode.startsWith("1");
            const seatSub = selectedFlight.giaVe + (isBiz ? PHU_THU_THUONG_GIA : 0);
            const seatDiscount = idx === seatsToBook.length - 1
                ? Math.min(seatSub, remainingDiscount)
                : Math.min(seatSub, Math.floor(discount / seatsToBook.length));
            remainingDiscount = Math.max(0, remainingDiscount - seatDiscount);
            const seatTotal = Math.max(0, seatSub - seatDiscount);
            batchItems.push({
                soGhe: seatCode,
                hoTen: pax.hoTen,
                cccd: pax.cccd,
                ngaySinh: pax.dob || "2000-01-01",
                gioiTinh: pax.gender || "Nam",
                tongTien: seatTotal
            });
        });

        let createdBookings = [];

        if (isRealAuthed()) {
            try {
                const res = await SkyBookAPI.request("POST", "/sync/bookings/batch", {
                    maCB: selectedFlight.maCB,
                    isPending,
                    paymentMethod: method,
                    maGG: appliedPromo ? appliedPromo.maGG : null,
                    items: batchItems
                });
                createdBookings = (res && Array.isArray(res.bookings)) ? res.bookings : [];
                await syncPublicFromBackend(true);
                await syncBookingsFromBackend(true);
            } catch (err) {
                if (/access denied|401|403|forbidden|unauthorized/i.test(err.message || "")) {
                    SkyBookAPI.setToken(null);
                    showToast("Phi\u00ean \u0111\u0103ng nh\u1eadp \u0111\u00e3 h\u1ebft h\u1ea1n, vui l\u00f2ng \u0111\u0103ng nh\u1eadp l\u1ea1i b\u1eb1ng t\u00e0i kho\u1ea3n th\u1eadt!", true);
                    openAuthModal("login");
                    return;
                }
                showToast(err.message || "Đặt vé thất bại trên máy chủ!", true);
                await syncPublicFromBackend(true);
                return;
            }
        } else {
            const db = SkyBookAPI.getDB();
            if (!db.occupiedSeats[selectedFlight.maCB]) db.occupiedSeats[selectedFlight.maCB] = [];
            const conflictSeats = selectedSeats.filter(s => db.occupiedSeats[selectedFlight.maCB].includes(s));
            if (conflictSeats.length) {
                showToast(`Ghế ${conflictSeats.join(", ")} vừa có người khác đặt, vui lòng chọn ghế khác!`, true);
                selectedSeats = selectedSeats.filter(s => !conflictSeats.includes(s));
                renderSeatMap();
                renderPassengerForms();
                updatePriceBreakdown();
                return;
            }

            const nowStr = new Date().toLocaleString("vi-VN");
            const expAt = isPending ? (Date.now() + 15 * 60 * 1000) : null;

            batchItems.forEach((it, idx) => {
                const isBiz = it.soGhe.startsWith("1");
                const maDatCho = "SB" + Math.floor(100000 + Math.random() * 899900 + idx);
                const maVe = isPending ? null : ("VE" + Math.floor(1000000 + Math.random() * 8999000 + idx));
                const record = {
                    maDatCho,
                    maVe,
                    maKH: currentUser.maKH || currentUser.maTK,
                    maCB: selectedFlight.maCB,
                    soGhe: it.soGhe,
                    hangGhe: isBiz ? "THUONG_GIA" : "PHO_THONG",
                    hanhKhach: it.hoTen,
                    cccd: it.cccd,
                    ngaySinh: it.ngaySinh,
                    gioiTinh: it.gioiTinh,
                    tongTien: it.tongTien,
                    phuongThuc: isPending ? "CHO_CHUYEN_KHOAN" : method,
                    trangThai: isPending ? "CHO_THANH_TOAN" : "DA_THANH_TOAN",
                    expiresAt: expAt,
                    ngayDat: nowStr
                };
                db.bookings.unshift(record);
                db.occupiedSeats[selectedFlight.maCB].push(it.soGhe);
                createdBookings.push(record);
            });

            SkyBookAPI.saveDB(db);
            SkyBookAPI.pushLog(
                "POST",
                "/bookings",
                { maCB: selectedFlight.maCB, soGhe: seatsToBook, soLuongVe: seatsToBook.length, mode: isPending ? "HOLD_15M" : method },
                { soLuongVe: createdBookings.length, maDatCho: createdBookings.map(x => x.maDatCho), maVe: createdBookings.map(x => x.maVe), tongTien: total }
            );
        }

        addSystemLog(
            isPending ? "HOLD_BOOKING" : "PAID_BOOKING",
            `Tạo ${createdBookings.length} vé (${seatsToBook.join(", ")}) - Chuyến ${selectedFlight.maCB}`
        );

        stopHoldTimer();
        selectedSeats = [];
        passengerDrafts = {};
        appliedPromo = null;
        refreshInspector();
        navigate("my-tickets");
        const first = createdBookings[0];
        if (createdBookings.length === 1 && first) {
            showToast(isPending
                ? `Đã giữ chỗ ${first.maDatCho} trong 15 phút! Vui lòng hoàn tất thanh toán trước khi hết hạn.`
                : `Thanh toán thành công! Đã phát hành vé điện tử ${first.maVe}.`);
        } else {
            showToast(isPending
                ? `Đã giữ chỗ ${createdBookings.length} vé (ghế ${seatsToBook.join(", ")}) trong 15 phút! Vui lòng hoàn tất thanh toán trước khi hết hạn.`
                : `Thanh toán thành công ${createdBookings.length} vé (ghế ${seatsToBook.join(", ")})!`);
        }
    }

    function handleCompleteBooking(e) {
        if (e && e.preventDefault) e.preventDefault();
        saveNewBooking(false);
    }

    function handleCreatePendingBooking() {
        saveNewBooking(true);
    }

    /* ==================== 3. VÉ CỦA TÔI & HỒ SƠ ==================== */
    function renderMyTickets(skipSync = false) {
        if (!currentUser) return;
        if (!skipSync && isRealAuthed()) {
            syncBookingsFromBackend(false).then(ok => { if (ok && currentView === "my-tickets") renderMyTickets(true); });
        }
        const db = SkyBookAPI.getDB();
        const acc = db.accounts.find(a => a.email === currentUser.email) || currentUser;

        const maKhEl = document.getElementById("profMaKH");
        const hoTenEl = document.getElementById("profHoTen");
        const sdtEl = document.getElementById("profSDT");
        const diaChiEl = document.getElementById("profDiaChi");
        if (maKhEl) maKhEl.value = acc.maKH || acc.maTK || "";
        if (hoTenEl) hoTenEl.value = acc.hoTen || "";
        if (sdtEl) sdtEl.value = acc.sdt || "";
        if (diaChiEl) diaChiEl.value = acc.diaChi || "";

        const listEl = document.getElementById("myBookingsList");
        if (!listEl) return;

        const myKey = acc.maKH || acc.maTK;
        const myBookings = db.bookings.filter(b => b.maKH === myKey || b.hanhKhach === acc.hoTen);

        if (!myBookings.length) {
            listEl.innerHTML = `<p class="mau-chu-chua-co-ve">Bạn chưa có đơn đặt chỗ nào. Hãy tìm chuyến bay để đặt vé!</p>`;
            return;
        }

        listEl.innerHTML = myBookings.map(b => {
            const fl = db.flights.find(f => f.maCB === b.maCB);
            const route = fl ? `${fl.maSBDi} ➔ ${fl.maSBDen} (${(fl.thoiGianKhoiHanh || "").replace("T", " ")})` : b.maCB;
            const revCheck = getReviewEligibility(b, db);
            return `
                <div class="the-don-dat-cho">
                    <div class="tieu-de-khu-vuc" style="margin-bottom:8px">
                        <div><strong>Mã đặt chỗ: ${b.maDatCho}</strong> ${b.maVe ? `• Vé: <strong>${b.maVe}</strong>` : ""}</div>
                        ${formatStatusBadge(b.trangThai)}
                    </div>
                    <div class="mau-chu-chi-tiet-ve" style="font-size:14px">
                        <div>Chuyến bay: <strong>${b.maCB}</strong> — ${route}</div>
                        <div>Hành khách: <strong>${b.hanhKhach}</strong> • Ghế: <strong>${b.soGhe}</strong> (${b.hangGhe === "THUONG_GIA" ? "Thương gia" : "Phổ thông"})</div>
                        <div>Tổng tiền: <strong class="mau-chu-tong-tien-ve">${dinhDangTien(b.tongTien)}</strong> • Ngày đặt: ${b.ngayDat || ""}</div>
                    </div>
                    ${b.trangThai === "CHO_THANH_TOAN" ? `
                        <div style="margin-top:10px;padding:8px 12px;background:#fffbeb;border:1px solid #f59e0b;border-radius:8px;color:#b45309;font-size:13.5px;display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                            <span>⏳ Thời gian giữ chỗ còn lại: <strong data-pending-countdown="${b.maDatCho}" data-expires-at="${b.expiresAt || ""}" style="font-size:15px;font-variant-numeric:tabular-nums;color:#d97706;">${formatRemainingTime(b.expiresAt)}</strong></span>
                            <span style="font-size:12px;color:#92400e;">Tự động hủy &amp; nhả ghế khi về 00:00</span>
                        </div>
                    ` : ""}
                    <div class="cach-tren-12" style="display:flex;gap:8px;flex-wrap:wrap">
                        ${b.trangThai === "CHO_THANH_TOAN" ? `
                            <button class="nut nut-chinh nut-nho" onclick="App.payPendingBooking('${b.maDatCho}')">Thanh toán ngay</button>
                            <button class="nut nut-vang nut-nho" onclick="App.simulatePendingExpiry('${b.maDatCho}')">Test quá hạn 15p (3s)</button>
                        ` : ""}
                        ${b.trangThai === "DA_THANH_TOAN" ? `
                            <button class="nut nut-vien nut-nho" onclick="App.viewTicketModal('${b.maDatCho}')">Xem vé điện tử</button>
                            <button class="nut nut-vien nut-nho" onclick="App.openCancelModal('${b.maDatCho}')">Yêu cầu Đổi / Hủy vé</button>
                            ${revCheck.alreadyReviewed
                                ? `<button type="button" class="nut nut-vien nut-nho" disabled style="opacity:0.65;cursor:not-allowed;">✓ Đã đánh giá</button>`
                                : (!revCheck.hasDeparted
                                    ? `<button type="button" class="nut nut-vien nut-nho" disabled title="Chỉ đánh giá sau giờ khởi hành" style="opacity:0.65;cursor:not-allowed;">Đánh giá (Sau giờ bay)</button>`
                                    : `<button class="nut nut-vien nut-nho" onclick="App.openReviewModal('${b.maCB}', '${b.maDatCho}')">Đánh giá chuyến bay</button>`)}
                        ` : ""}
                    </div>
                </div>`;
        }).join("");
    }

    async function handleUpdateProfile(e) {
        if (e && e.preventDefault) e.preventDefault();
        if (!currentUser) return;
        const hoTen = (document.getElementById("profHoTen")?.value || "").trim();
        const sdt = (document.getElementById("profSDT")?.value || "").trim();
        const diaChi = (document.getElementById("profDiaChi")?.value || "").trim();

        if (isRealAuthed()) {
            try {
                await SkyBookAPI.request("PUT", "/sync/profile", { hoTen, sdt, diaChi });
            } catch (err) {
                showToast(err.message || "Không thể cập nhật hồ sơ lên máy chủ!", true);
                return;
            }
        }

        const db = SkyBookAPI.getDB();
        const acc = db.accounts.find(a => a.email === currentUser.email);
        if (acc) {
            acc.hoTen = hoTen;
            acc.sdt = sdt;
            acc.diaChi = diaChi;
            SkyBookAPI.saveDB(db);
        }
        currentUser.hoTen = hoTen;
        currentUser.sdt = sdt;
        currentUser.diaChi = diaChi;
        addSystemLog("UPDATE_PROFILE", `Cập nhật hồ sơ khách hàng ${currentUser.email}`);
        renderHeader();
        showToast("Đã cập nhật thông tin hồ sơ cá nhân!");
    }

    async function payPendingBooking(maDatCho) {
        if (isRealAuthed()) {
            try {
                const res = await SkyBookAPI.request("POST", `/sync/bookings/${maDatCho}/pay`, { phuongThuc: "VNPAY_QR" });
                await syncPublicFromBackend(true);
                await syncBookingsFromBackend(true);
                addSystemLog("PAY_PENDING", `Thanh toán hoàn tất đơn ${maDatCho}, xuất vé ${res.maVe || ""}`);
                renderMyTickets(true);
                showToast(res.message || `Thanh toán thành công đơn ${maDatCho}!`);
                return;
            } catch (err) {
                showToast(err.message || "Thanh toán thất bại!", true);
                return;
            }
        }
        const db = SkyBookAPI.getDB();
        const bk = db.bookings.find(b => b.maDatCho === maDatCho);
        if (!bk || bk.trangThai !== "CHO_THANH_TOAN") return;
        bk.trangThai = "DA_THANH_TOAN";
        bk.maVe = "VE" + Math.floor(1000000 + Math.random() * 9000000);
        bk.phuongThuc = "VNPAY_QR";
        bk.expiresAt = null;
        SkyBookAPI.saveDB(db);
        addSystemLog("PAY_PENDING", `Thanh toán hoàn tất đơn ${maDatCho}, xuất vé ${bk.maVe}`);
        renderMyTickets(true);
        showToast(`Thanh toán thành công! Đã phát hành vé điện tử ${bk.maVe}.`);
    }

    function simulatePendingExpiry(maDatCho) {
        const db = SkyBookAPI.getDB();
        const bk = db.bookings.find(b => b.maDatCho === maDatCho);
        if (!bk) return;
        bk.expiresAt = Date.now() + 3000;
        SkyBookAPI.saveDB(db);
        document.querySelectorAll(`[data-pending-countdown="${maDatCho}"]`).forEach(el => {
            el.setAttribute("data-expires-at", String(bk.expiresAt));
            el.textContent = "00:03";
        });
        showToast(`Đơn ${maDatCho} sẽ hết hạn sau 3 giây để kiểm thử tự động hủy & nhả ghế...`);
        setTimeout(async () => {
            if (isRealAuthed()) {
                try {
                    await SkyBookAPI.request("POST", `/sync/bookings/${maDatCho}/expire`);
                    await syncPublicFromBackend(true);
                    await syncBookingsFromBackend(true);
                } catch (e) {}
            }
            checkExpiredBookings();
            if (currentView === "my-tickets") renderMyTickets(true);
            showToast(`Đơn ${maDatCho} đã quá hạn 15 phút, tự động hủy và trả ghế ${bk.soGhe}!`, true);
        }, 3200);
    }

    function viewTicketModal(maDatCho) {
        const db = SkyBookAPI.getDB();
        const b = db.bookings.find(x => x.maDatCho === maDatCho);
        if (!b) return;
        const fl = db.flights.find(f => f.maCB === b.maCB);
        const bgStyle = getTicketBgStyle(fl ? fl.maSBDen : "HAN");
        document.getElementById("actionModalTitle").textContent = `Vé điện tử — ${b.maVe || b.maDatCho}`;
        document.getElementById("actionModalBody").innerHTML = `
            <div class="ve-dien-tu-nen" style="${bgStyle}">
                <p><strong>Mã đặt chỗ (PNR):</strong> ${b.maDatCho}</p>
                <p><strong>Số vé điện tử:</strong> ${b.maVe}</p>
                <p><strong>Hành khách:</strong> ${b.hanhKhach} (CCCD: ${b.cccd})</p>
                <p><strong>Chuyến bay:</strong> ${b.maCB} ${fl ? `(${fl.maSBDi} ➔ ${fl.maSBDen} — ${fl.thoiGianKhoiHanh.replace("T", " ")})` : ""}</p>
                <p><strong>Ghế ngồi:</strong> ${b.soGhe} (${b.hangGhe === "THUONG_GIA" ? "Thương gia" : "Phổ thông"})</p>
                <p><strong>Tổng tiền đã thanh toán:</strong> ${dinhDangTien(b.tongTien)} (${b.phuongThuc})</p>
                <p class="cach-tren-12"><strong>Trạng thái:</strong> ${formatStatusBadge(b.trangThai)}</p>
            </div>`;
        document.getElementById("actionModal").classList.remove("an");
    }

    function openCancelModal(maDatCho) {
        document.getElementById("actionModalTitle").textContent = `Gửi yêu cầu Đổi / Hủy vé (${maDatCho})`;
        document.getElementById("actionModalBody").innerHTML = `
            <form onsubmit="App.submitChangeRequest(event, '${maDatCho}')">
                <div class="nhom-nhap-lieu">
                    <label>Loại yêu cầu</label>
                    <select id="reqChangeType">
                        <option value="HUY_VE">Hủy vé & Hoàn tiền</option>
                        <option value="DOI_VE">Đổi ngày / giờ bay</option>
                    </select>
                </div>
                <div class="nhom-nhap-lieu">
                    <label>Lý do chi tiết *</label>
                    <textarea id="reqChangeReason" rows="3" placeholder="Nhập lý do đổi hoặc hủy vé..." required></textarea>
                </div>
                <button type="submit" class="nut nut-chinh nut-rong-100">Gửi yêu cầu tới Nhân viên hỗ trợ</button>
            </form>`;
        document.getElementById("actionModal").classList.remove("an");
    }

    function submitChangeRequest(e, maDatCho) {
        e.preventDefault();
        const loai = document.getElementById("reqChangeType").value;
        const lyDo = document.getElementById("reqChangeReason").value.trim();
        const db = SkyBookAPI.getDB();
        const bk = db.bookings.find(b => b.maDatCho === maDatCho);
        if (!bk) return;
        const maDoiTra = "DT" + String(db.changeRequests.length + 1).padStart(3, "0");
        db.changeRequests.unshift({
            maDoiTra,
            maVe: bk.maVe || bk.maDatCho,
            maDatCho: bk.maDatCho,
            maCB: bk.maCB,
            soGhe: bk.soGhe,
            loaiYeuCau: loai,
            lyDo,
            soTienHoan: loai === "HUY_VE" ? Math.round(bk.tongTien * 0.9) : 0,
            trangThai: "CHO_XU_LY"
        });
        SkyBookAPI.saveDB(db);
        addSystemLog("CREATE_CHANGE_REQ", `Gửi yêu cầu ${maDoiTra} (${loai}) cho đơn ${maDatCho}`);
        closeModal("actionModal");
        showToast(`Đã gửi yêu cầu ${maDoiTra} tới bộ phận Nhân viên hỗ trợ!`);
    }

    function getReviewEligibility(booking, db) {
        if (!booking || booking.trangThai !== "DA_THANH_TOAN") {
            return { allowed: false, hasDeparted: false, alreadyReviewed: false, reason: "Chỉ vé đã thanh toán mới được đánh giá!" };
        }
        const fl = (db.flights || []).find(f => f.maCB === booking.maCB);
        const depMs = fl && fl.thoiGianKhoiHanh ? new Date(fl.thoiGianKhoiHanh).getTime() : 0;
        const hasDeparted = !depMs || Number.isNaN(depMs) || Date.now() >= depMs;
        const myKey = currentUser ? (currentUser.maKH || currentUser.maTK) : booking.maKH;
        const alreadyReviewed = (db.reviews || []).some(r =>
            (r.maDatCho && r.maDatCho === booking.maDatCho) ||
            (!r.maDatCho && r.maCB === booking.maCB && r.maKH === myKey)
        );
        let reason = "";
        if (alreadyReviewed) reason = "Bạn đã gửi đánh giá cho vé này rồi!";
        else if (!hasDeparted) reason = "Chỉ có thể đánh giá sau khi chuyến bay đã khởi hành!";
        return { allowed: hasDeparted && !alreadyReviewed, hasDeparted, alreadyReviewed, reason };
    }

    function openReviewModal(maCB, maDatCho = "") {
        const db = SkyBookAPI.getDB();
        const bk = maDatCho
            ? db.bookings.find(b => b.maDatCho === maDatCho)
            : db.bookings.find(b => b.maCB === maCB && b.trangThai === "DA_THANH_TOAN" && (b.maKH === (currentUser?.maKH || currentUser?.maTK)));
        const check = getReviewEligibility(bk, db);
        if (!check.allowed) {
            showToast(check.reason || "Không thể đánh giá vé này!", true);
            return;
        }
        document.getElementById("actionModalTitle").textContent = `Đánh giá chuyến bay ${maCB}${maDatCho ? ` (${maDatCho})` : ""}`;
        document.getElementById("actionModalBody").innerHTML = `
            <form onsubmit="App.submitReview(event, '${maCB}', '${maDatCho}')">
                <div class="nhom-nhap-lieu">
                    <label>Số sao đánh giá</label>
                    <select id="revStars">
                        <option value="5">★★★★★ (5 sao - Tuyệt vời)</option>
                        <option value="4">★★★★☆ (4 sao - Tốt)</option>
                        <option value="3">★★★☆☆ (3 sao - Bình thường)</option>
                        <option value="2">★★☆☆☆ (2 sao - Chưa hài lòng)</option>
                        <option value="1">★☆☆☆☆ (1 sao - Rất tệ)</option>
                    </select>
                </div>
                <div class="nhom-nhap-lieu">
                    <label>Nhận xét của bạn *</label>
                    <textarea id="revContent" rows="3" placeholder="Chia sẻ trải nghiệm chuyến bay..." required></textarea>
                </div>
                <button type="submit" class="nut nut-chinh nut-rong-100">Gửi đánh giá</button>
            </form>`;
        document.getElementById("actionModal").classList.remove("an");
    }

    async function submitReview(e, maCB, maDatCho = "") {
        e.preventDefault();
        const db = SkyBookAPI.getDB();
        const bk = maDatCho
            ? db.bookings.find(b => b.maDatCho === maDatCho)
            : db.bookings.find(b => b.maCB === maCB && b.trangThai === "DA_THANH_TOAN" && (b.maKH === (currentUser?.maKH || currentUser?.maTK)));
        const check = getReviewEligibility(bk, db);
        if (!check.allowed) {
            showToast(check.reason || "Không thể gửi đánh giá cho vé này!", true);
            closeModal("actionModal");
            return;
        }
        const soSao = Number(document.getElementById("revStars").value);
        const noiDung = document.getElementById("revContent").value.trim();

        if (isRealAuthed()) {
            try {
                await SkyBookAPI.request("POST", "/sync/reviews", { maCB, soSao, noiDung });
                await syncPublicFromBackend(true);
            } catch (err) {
                showToast(err.message || "Không thể gửi đánh giá lên máy chủ!", true);
                return;
            }
        } else {
            db.reviews.unshift({
                maDG: Date.now(),
                maDatCho: bk ? bk.maDatCho : maDatCho,
                maKH: currentUser.maKH || currentUser.maTK,
                tenKH: currentUser.hoTen || currentUser.email,
                maCB,
                soSao,
                noiDung,
                ngayDG: new Date().toLocaleString("vi-VN"),
                trangThai: "CONG_KHAI"
            });
            SkyBookAPI.saveDB(db);
        }

        addSystemLog("NEW_REVIEW", `Đánh giá ${soSao} sao cho chuyến bay ${maCB}`);
        filterAndRenderFlights();
        if (currentView === "my-tickets") renderMyTickets(true);
        closeModal("actionModal");
        showToast("Cảm ơn bạn đã gửi đánh giá chuyến bay!");
    }

    /* ==================== PHẦN 4: MÀN HÌNH NHÂN VIÊN HỖ TRỢ KHÁCH HÀNG ==================== */
    function renderSupportDashboard(skipSync = false) {
        if (!skipSync && isRealAuthed()) {
            syncBookingsFromBackend(false).then(ok => { if (ok && currentView === "support") renderSupportDashboard(true); });
        }
        const db = SkyBookAPI.getDB();
        const q = (document.getElementById("supportSearchInput")?.value || "").trim().toLowerCase();

        const bkBody = document.getElementById("supportBookingsBody");
        if (bkBody) {
            const list = db.bookings.filter(b =>
                !q ||
                (b.maDatCho || "").toLowerCase().includes(q) ||
                (b.maVe || "").toLowerCase().includes(q) ||
                (b.hanhKhach || "").toLowerCase().includes(q)
            );
            bkBody.innerHTML = list.map(b => `
                <tr>
                    <td><strong>${b.maDatCho}</strong><br><small class="mau-chu-bang-ho-tro">${b.maVe || "Chưa xuất vé"}</small></td>
                    <td>${b.hanhKhach}<br><small class="mau-chu-bang-ho-tro">${b.cccd || ""}</small></td>
                    <td>${b.maCB} / Ghế <strong>${b.soGhe}</strong></td>
                    <td>${dinhDangTien(b.tongTien)}</td>
                    <td>${formatStatusBadge(b.trangThai)}${b.trangThai === "CHO_THANH_TOAN" && b.expiresAt ? `<div style="font-size:12px;color:#d97706;margin-top:4px;">Còn lại: <strong data-pending-countdown="${b.maDatCho}" data-expires-at="${b.expiresAt}">${formatRemainingTime(b.expiresAt)}</strong></div>` : ""}</td>
                    <td>
                        ${b.trangThai === "CHO_THANH_TOAN"
                            ? `<button class="nut nut-chinh nut-nho" onclick="App.supportConfirmPayment('${b.maDatCho}')">Xác nhận thu tiền</button>`
                            : `<button class="nut nut-vien nut-nho" onclick="App.viewTicketModal('${b.maDatCho}')">Xem chi tiết</button>`}
                    </td>
                </tr>`).join("") || `<tr><td colspan="6" class="mau-chu-bang-ho-tro">Không tìm thấy đơn đặt chỗ phù hợp.</td></tr>`;
        }

        const reqBody = document.getElementById("supportRequestsBody");
        if (reqBody) {
            reqBody.innerHTML = db.changeRequests.map(r => `
                <tr>
                    <td><strong>${r.maDoiTra}</strong></td>
                    <td>${r.maVe}<br><small class="mau-chu-bang-ho-tro">${r.maDatCho}</small></td>
                    <td>${r.loaiYeuCau === "HUY_VE" ? "Hủy vé / Hoàn tiền" : "Đổi vé"}</td>
                    <td>${r.lyDo}</td>
                    <td>${dinhDangTien(r.soTienHoan)}</td>
                    <td>${formatStatusBadge(r.trangThai)}</td>
                    <td>
                        ${r.trangThai === "CHO_XU_LY"
                            ? `<button class="nut nut-xanh-la nut-nho" onclick="App.processChangeRequest('${r.maDoiTra}', true)">Duyệt</button>
                               <button class="nut nut-do nut-nho" onclick="App.processChangeRequest('${r.maDoiTra}', false)">Từ chối</button>`
                            : "Đã xử lý"}
                    </td>
                </tr>`).join("") || `<tr><td colspan="7" class="mau-chu-bang-ho-tro">Chưa có yêu cầu đổi/hủy vé nào.</td></tr>`;
        }

        const revList = document.getElementById("reviewModerationList");
        if (revList) {
            revList.innerHTML = db.reviews.map(rv => `
                <div class="dong-ma-giam-gia">
                    <div>
                        <strong>Chuyến ${rv.maCB}</strong> (${"★".repeat(rv.soSao)}) — ${formatStatusBadge(rv.trangThai)}
                        <div class="mau-chu-bang-ho-tro" style="font-size:13px;margin-top:4px">${rv.noiDung}</div>
                    </div>
                    <button class="nut nut-vien nut-nho" onclick="App.toggleReviewStatus(${rv.maDG})">
                        ${rv.trangThai === "CONG_KHAI" ? "Ẩn đánh giá" : "Hiện lại"}
                    </button>
                </div>`).join("") || `<p class="mau-chu-bang-ho-tro">Chưa có đánh giá nào.</p>`;
        }
    }

    function supportConfirmPayment(maDatCho) {
        payPendingBooking(maDatCho);
        renderSupportDashboard();
    }

    function processChangeRequest(maDoiTra, approve) {
        const db = SkyBookAPI.getDB();
        const req = db.changeRequests.find(r => r.maDoiTra === maDoiTra);
        if (!req) return;
        req.trangThai = approve ? "DA_DUYET" : "TU_CHOI";
        if (approve && req.loaiYeuCau === "HUY_VE") {
            const bk = db.bookings.find(b => b.maDatCho === req.maDatCho);
            if (bk) {
                bk.trangThai = "DA_HUY";
                if (db.occupiedSeats[bk.maCB]) {
                    db.occupiedSeats[bk.maCB] = db.occupiedSeats[bk.maCB].filter(s => s !== bk.soGhe);
                }
            }
        }
        SkyBookAPI.saveDB(db);
        addSystemLog("PROCESS_CHANGE_REQ", `${approve ? "Duyệt" : "Từ chối"} yêu cầu ${maDoiTra}`);
        renderSupportDashboard();
        showToast(approve ? `Đã duyệt yêu cầu ${maDoiTra}!` : `Đã từ chối yêu cầu ${maDoiTra}.`);
    }

    function toggleReviewStatus(maDG) {
        const db = SkyBookAPI.getDB();
        const rv = db.reviews.find(r => r.maDG === maDG);
        if (!rv) return;
        rv.trangThai = rv.trangThai === "CONG_KHAI" ? "DA_AN" : "CONG_KHAI";
        SkyBookAPI.saveDB(db);
        renderSupportDashboard();
        showToast("Đã cập nhật trạng thái hiển thị đánh giá!");
    }

    /* ==================== PHẦN 5: MÀN HÌNH QUẢN TRỊ VIÊN (ADMIN) ==================== */
    function renderAdminDashboard() {
        const db = SkyBookAPI.getDB();

        const statsEl = document.getElementById("adminStatsGrid");
        if (statsEl) {
            const paidBookings = db.bookings.filter(b => b.trangThai === "DA_THANH_TOAN");
            const revenue = paidBookings.reduce((sum, b) => sum + Number(b.tongTien || 0), 0);
            statsEl.innerHTML = `
                <div class="the-thong-ke"><small>Tổng doanh thu đã thu</small><strong>${dinhDangTien(revenue)}</strong></div>
                <div class="the-thong-ke"><small>Vé đã phát hành</small><strong>${paidBookings.length} vé</strong></div>
                <div class="the-thong-ke"><small>Chuyến bay đang khai thác</small><strong>${db.flights.length} chuyến</strong></div>
                <div class="the-thong-ke"><small>Tài khoản hệ thống</small><strong>${db.accounts.length} tài khoản</strong></div>`;
        }

        const flBody = document.getElementById("adminFlightsBody");
        if (flBody) {
            flBody.innerHTML = db.flights.map(f => `
                <tr>
                    <td><strong>${f.maCB}</strong></td>
                    <td>${db.airlines[f.maHang] || f.maHang}</td>
                    <td>${f.maSBDi} ➔ ${f.maSBDen}<br><small class="mau-chu-bang-chuyen-bay">${(f.thoiGianKhoiHanh || "").replace("T", " ")}</small></td>
                    <td>${dinhDangTien(f.giaVe)}</td>
                    <td><button class="nut nut-do nut-nho" onclick="App.deleteFlight('${f.maCB}')">Xóa</button></td>
                </tr>`).join("");
        }

        const promoEl = document.getElementById("adminPromoList");
        if (promoEl) {
            promoEl.innerHTML = db.promos.map(p => `
                <div class="dong-ma-giam-gia">
                    <div>
                        <strong>${p.maGG}</strong> — ${p.tenMa}
                        <small class="mau-chu-bang-khuyen-mai" style="display:block">Giảm: ${p.loaiGiam === "PHAN_TRAM" ? p.giaTriGiam + "%" : dinhDangTien(p.giaTriGiam)} • HSD: ${p.ngayHetHan}</small>
                    </div>
                    <button class="nut nut-vien nut-nho" onclick="App.deletePromo('${p.maGG}')">Xóa</button>
                </div>`).join("");
        }

        const usrBody = document.getElementById("adminUsersBody");
        if (usrBody) {
            usrBody.innerHTML = db.accounts.map(a => `
                <tr>
                    <td><strong>${a.email}</strong><br><small class="mau-chu-bang-tai-khoan">${a.hoTen}</small></td>
                    <td>${a.vaiTro}</td>
                    <td>${formatStatusBadge(a.trangThai)}</td>
                    <td>
                        ${a.vaiTro === "QUAN_TRI"
                            ? `<small class="mau-chu-bang-tai-khoan">Được bảo vệ</small>`
                            : `<button class="nut nut-vien nut-nho" onclick="App.toggleUserLock('${a.maTK}')">${a.trangThai === "KHOA" ? "Mở khóa" : "Khóa TK"}</button>`}
                    </td>
                </tr>`).join("");
        }

        const logsEl = document.getElementById("systemLogsList");
        if (logsEl) {
            logsEl.innerHTML = (db.logs || []).slice(0, 20).map(l =>
                `<div class="dong-nhat-ky"><code>[${l.time}]</code> <strong>${l.action}</strong> (${l.actor}) — ${l.detail}</div>`
            ).join("");
        }
    }

    function handleAdminAddFlight(e) {
        e.preventDefault();
        const maCB = document.getElementById("newMaCB").value.trim().toUpperCase();
        const maHang = document.getElementById("newMaHang").value;
        const maSBDi = document.getElementById("newSBDi").value;
        const maSBDen = document.getElementById("newSBDen").value;
        const thoiGianKhoiHanh = document.getElementById("newKhoiHanh").value;
        const giaVe = Number(document.getElementById("newGiaVe").value);

        if (maSBDi === maSBDen) {
            showToast("Sân bay đi và sân bay đến không được trùng nhau!", true);
            return;
        }
        const db = SkyBookAPI.getDB();
        if (db.flights.some(f => f.maCB === maCB)) {
            showToast(`Mã chuyến bay ${maCB} đã tồn tại!`, true);
            return;
        }
        const dep = new Date(thoiGianKhoiHanh);
        const arr = new Date(dep.getTime() + 120 * 60 * 1000);
        const thoiGianHaCanh = isNaN(arr.getTime()) ? thoiGianKhoiHanh : arr.toISOString().slice(0, 16);

        db.flights.push({ maCB, maHang, maSBDi, maSBDen, thoiGianKhoiHanh, thoiGianHaCanh, giaVe, trangThai: "DUNG_GIO" });
        db.occupiedSeats[maCB] = [];
        SkyBookAPI.saveDB(db);
        addSystemLog("ADD_FLIGHT", `Thêm chuyến bay ${maCB} (${maSBDi} -> ${maSBDen})`);
        e.target.reset();
        renderAdminDashboard();
        showToast(`Đã thêm chuyến bay ${maCB} thành công!`);
    }

    function deleteFlight(maCB) {
        const db = SkyBookAPI.getDB();
        if (db.bookings.some(b => b.maCB === maCB && b.trangThai === "DA_THANH_TOAN")) {
            showToast(`Không thể xóa chuyến bay ${maCB} vì đang có vé đã thanh toán được bảo vệ!`, true);
            return;
        }
        db.flights = db.flights.filter(f => f.maCB !== maCB);
        SkyBookAPI.saveDB(db);
        addSystemLog("DELETE_FLIGHT", `Xóa chuyến bay ${maCB}`);
        renderAdminDashboard();
        showToast(`Đã xóa chuyến bay ${maCB}.`);
    }

    function handleAdminAddPromo(e) {
        e.preventDefault();
        const maGG = document.getElementById("newMaGG").value.trim().toUpperCase();
        const tenMa = document.getElementById("newTenMa").value.trim();
        const giaTriGiam = Number(document.getElementById("newGiaTriGiam").value);
        const ngayHetHan = document.getElementById("newNgayHetHan").value;

        const db = SkyBookAPI.getDB();
        if (db.promos.some(p => p.maGG === maGG)) {
            showToast(`Mã giảm giá ${maGG} đã tồn tại!`, true);
            return;
        }
        db.promos.unshift({
            maGG, tenMa,
            loaiGiam: giaTriGiam <= 100 ? "PHAN_TRAM" : "TIEN_MAT",
            giaTriGiam, ngayHetHan
        });
        SkyBookAPI.saveDB(db);
        addSystemLog("ADD_PROMO", `Tạo mã giảm giá ${maGG}`);
        e.target.reset();
        renderAdminDashboard();
        showToast(`Đã tạo mã giảm giá ${maGG}!`);
    }

    function deletePromo(maGG) {
        const db = SkyBookAPI.getDB();
        db.promos = db.promos.filter(p => p.maGG !== maGG);
        SkyBookAPI.saveDB(db);
        addSystemLog("DELETE_PROMO", `Xóa mã giảm giá ${maGG}`);
        renderAdminDashboard();
        showToast(`Đã xóa mã giảm giá ${maGG}.`);
    }

    async function toggleUserLock(maTK) {
        const db = SkyBookAPI.getDB();
        const acc = db.accounts.find(a => a.maTK === maTK);
        if (!acc) return;
        if (SkyBookAPI.isRealBackend()) {
            try {
                const updated = await SkyBookAPI.request("PUT", `/admin/users/${encodeURIComponent(maTK)}/toggle-lock`);
                acc.trangThai = updated.trangThai || (acc.trangThai === "BI_KHOA" ? "HOAT_DONG" : "BI_KHOA");
                SkyBookAPI.saveDB(db);
                addSystemLog("TOGGLE_LOCK", `Đổi trạng thái tài khoản ${acc.email} -> ${acc.trangThai}`);
                renderAdminDashboard();
                showToast(updated.message || `Đã cập nhật trạng thái tài khoản ${acc.email}: ${acc.trangThai}`);
                return;
            } catch (err) {
                showToast(err.message || "Không thể cập nhật trạng thái tài khoản trên máy chủ!", true);
                return;
            }
        }
        acc.trangThai = acc.trangThai === "KHOA" ? "HOAT_DONG" : "KHOA";
        SkyBookAPI.saveDB(db);
        addSystemLog("TOGGLE_LOCK", `Đổi trạng thái tài khoản ${acc.email} -> ${acc.trangThai}`);
        renderAdminDashboard();
        showToast(`Đã cập nhật trạng thái tài khoản ${acc.email}: ${acc.trangThai}`);
    }

    /* ==================== PHẦN 6: SOI JWT / JSON API & TỰ HỦY VÉ QUÁ HẠN ==================== */
    function toggleInspector() {
        const drawer = document.getElementById("inspectorDrawer");
        if (!drawer) return;
        drawer.classList.toggle("an");
        refreshInspector();
    }

    function refreshInspector() {
        const rawEl = document.getElementById("jwtRawBox");
        const claimsEl = document.getElementById("jwtClaimsBox");
        const logEl = document.getElementById("jsonLogBox");
        const tok = SkyBookAPI.getToken();

        if (rawEl) {
            rawEl.textContent = tok ? `Bearer ${tok}` : "Chưa đăng nhập (Khách truy cập công khai)";
        }
        if (claimsEl) {
            claimsEl.textContent = tok
                ? JSON.stringify(SkyBookAPI.decodeJwtPayload(tok), null, 2)
                : "{}";
        }
        if (logEl) {
            logEl.textContent = JSON.stringify(SkyBookAPI.getLogs(), null, 2);
        }
    }

    function checkExpiredBookings() {
        const db = SkyBookAPI.getDB();
        let changed = false;
        const now = Date.now();
        db.bookings.forEach(b => {
            if (b.trangThai === "CHO_THANH_TOAN" && b.expiresAt && now > b.expiresAt) {
                b.trangThai = "DA_HUY_QUA_HAN";
                if (db.occupiedSeats[b.maCB]) {
                    db.occupiedSeats[b.maCB] = db.occupiedSeats[b.maCB].filter(s => s !== b.soGhe);
                }
                changed = true;
            }
        });
        if (changed) {
            SkyBookAPI.saveDB(db);
            if (currentView === "search") filterAndRenderFlights();
            if (currentView === "my-tickets") renderMyTickets();
            if (currentView === "support") renderSupportDashboard();
        }
    }

    function init() {
        const cb = document.getElementById("toggleRealApi");
        if (cb) cb.checked = SkyBookAPI.isRealBackend();
        checkExpiredBookings();
        renderHeader();
        filterAndRenderFlights();
        refreshInspector();
        syncPublicFromBackend(true);
        if (expiryCheckInterval) clearInterval(expiryCheckInterval);
        expiryCheckInterval = setInterval(() => {
            checkExpiredBookings();
            updatePendingCountdowns();
        }, 1000);
    }

    return {
        init,
        switchDemoRole,
        toggleApiBackend,
        toggleBackendMode,
        navigate,
        openAuthModal,
        submitLogin,
        submitRegister,
        confirmOtp,
        logout,
        closeModal,
        togglePasswordVisibility,
        checkPasswordStrengthUI,
        handleSearchFlights,
        filterAndRenderFlights,
        startBooking,
        selectSeat,
        applyPromoCode,
        simulateTimerExpire,
        handleCompleteBooking,
        handleCreatePendingBooking,
        handleUpdateProfile,
        payPendingBooking,
        simulatePendingExpiry,
        viewFlightReviews,
        openForgotPasswordModal,
        submitForgotPassword,
        submitResetPassword,
        handleChangePassword,
        viewTicketModal,
        openCancelModal,
        submitChangeRequest,
        openReviewModal,
        submitReview,
        renderSupportDashboard,
        supportConfirmPayment,
        processChangeRequest,
        toggleReviewStatus,
        renderAdminDashboard,
        handleAdminAddFlight,
        deleteFlight,
        handleAdminAddPromo,
        deletePromo,
        toggleUserLock,
        toggleInspector,
        refreshInspector
    };
})();

document.addEventListener("DOMContentLoaded", App.init);
