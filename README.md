# SkyBook - Hệ Thống Bán Vé Máy Bay Trực Tuyến

## 1. Cấu trúc thư mục
- `database/skybook.sql`: Lược đồ cơ sở dữ liệu MySQL (15 bảng) và dữ liệu mẫu.
- `backend-springboot/`: Mã nguồn Backend Java 17 + Spring Boot 3.2 + Spring Security + JWT + JPA/MySQL.
- `frontend/`: Mã nguồn giao diện HTML5, CSS3, JavaScript (`index.html`, `css/style.css`, `js/api.js`, `js/app.js`).

## 2. Hướng dẫn chạy nhanh
### Cách 1: Chạy trực tiếp giao diện Frontend
1. Mở tệp `frontend/index.html` bằng trình duyệt hoặc Live Server.
2. Dùng thanh công cụ phía trên để chuyển đổi nhanh 4 vai trò: Khách truy cập, Khách hàng, Nhân viên hỗ trợ, Quản trị viên.
3. Nhấn nút `{ } JWT & JSON API Inspector` ở góc dưới bên phải để xem JWT Token và JSON Request/Response.

### Cách 2: Chạy Full-stack với MySQL và Java Spring Boot
1. Nạp `database/skybook.sql` vào MySQL để tạo CSDL `skybook_db`.
2. Chạy `mvn spring-boot:run` trong thư mục `backend-springboot`.
3. Tích chọn "Kết nối Spring Boot thật (8080)" trên giao diện web.
