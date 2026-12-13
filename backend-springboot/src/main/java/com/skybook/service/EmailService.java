package com.skybook.service;

import jakarta.mail.internet.MimeMessage;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.mail.javamail.MimeMessageHelper;
import org.springframework.stereotype.Service;

/**
 * =========================================================================
 * DỊCH VỤ GỬI EMAIL OTP XÁC THỰC TÀI KHOẢN
 * - Chạy trên máy cá nhân: gửi email HTML thực qua Gmail SMTP (cổng 587).
 * - Chạy trên Render gói Free (chặn cổng SMTP): nếu bật MAIL_DEMO_FALLBACK=true
 *   thì không làm sập API mà trả về false để hiển thị mã OTP dự phòng.
 * =========================================================================
 */
@Service
public class EmailService {

    private final JavaMailSender mailSender;

    @Value("${spring.mail.username:}")
    private String fromEmail;

    @Value("${spring.mail.password:}")
    private String mailPassword;

    @Value("${skybook.mail.demo-fallback:false}")
    private boolean demoFallback;

    public EmailService(JavaMailSender mailSender) {
        this.mailSender = mailSender;
    }

    public boolean sendOtpEmail(String toEmail, String hoTen, String otp) {
        if (fromEmail == null || fromEmail.isBlank()
                || fromEmail.contains("your_email")
                || mailPassword == null || mailPassword.isBlank()
                || mailPassword.contains("your_16_char")) {
            if (demoFallback) return false;
            throw new IllegalStateException(
                    "Chưa cấu hình Gmail & Mật khẩu ứng dụng 16 ký tự trong application.properties!");
        }

        try {
            MimeMessage message = mailSender.createMimeMessage();
            MimeMessageHelper helper = new MimeMessageHelper(message, false, "UTF-8");
            helper.setFrom(fromEmail, "SkyBook Flight Booking");
            helper.setTo(toEmail);
            helper.setSubject("[SkyBook] Mã OTP xác thực đăng ký tài khoản");

            String displayName = (hoTen != null && !hoTen.isBlank()) ? hoTen : "Quý khách";
            String htmlBody = "<div style='font-family:Arial,sans-serif;max-width:520px;margin:auto;padding:20px;border:1px solid #e2e8f0;border-radius:10px;'>"
                    + "<h2 style='color:#0f4c81;margin-top:0;'>Xác thực tài khoản SkyBook</h2>"
                    + "<p>Xin chào <strong>" + displayName + "</strong>,</p>"
                    + "<p>Mã OTP xác thực đăng ký tài khoản SkyBook của bạn là:</p>"
                    + "<div style='font-size:32px;font-weight:bold;letter-spacing:8px;color:#0f4c81;background:#f1f5f9;padding:16px;text-align:center;border-radius:8px;margin:16px 0;'>"
                    + otp
                    + "</div>"
                    + "<p style='color:#475569;font-size:14px;'>Mã OTP có hiệu lực trong <strong>5 phút</strong>. Vui lòng không chia sẻ mã này cho bất kỳ ai.</p>"
                    + "<hr style='border:none;border-top:1px solid #e2e8f0;margin:16px 0;'>"
                    + "<p style='color:#94a3b8;font-size:12px;'>Email tự động từ hệ thống đặt vé máy bay SkyBook.</p>"
                    + "</div>";

            helper.setText(htmlBody, true);
            mailSender.send(message);
            return true;
        } catch (Exception ex) {
            if (demoFallback) {
                return false;
            }
            throw new RuntimeException("Không thể gửi email OTP qua Gmail SMTP: " + ex.getMessage(), ex);
        }
    }
}
