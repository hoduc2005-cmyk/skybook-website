package com.skybook.controller;

import com.skybook.entity.TaiKhoan;
import com.skybook.repository.TaiKhoanRepository;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Optional;

@RestController
@RequestMapping("/api/admin")
@CrossOrigin(origins = "*")
public class AdminController {

    private final TaiKhoanRepository taiKhoanRepository;
    private final JdbcTemplate jdbcTemplate;

    public AdminController(TaiKhoanRepository taiKhoanRepository, JdbcTemplate jdbcTemplate) {
        this.taiKhoanRepository = taiKhoanRepository;
        this.jdbcTemplate = jdbcTemplate;
    }

    @GetMapping("/users")
    public ResponseEntity<?> getAllUsers() {
        String sql = "SELECT tk.MaTK, tk.Email, tk.VaiTro, tk.TrangThai, kh.MaKH, kh.HoTen, kh.SDT " +
                     "FROM TAI_KHOAN tk LEFT JOIN KHACH_HANG kh ON tk.MaTK = kh.MaTK ORDER BY tk.MaTK ASC";
        var rows = jdbcTemplate.queryForList(sql);
        var result = new ArrayList<Map<String, Object>>();
        for (var r : rows) {
            var item = new LinkedHashMap<String, Object>();
            item.put("maTK", r.get("MaTK"));
            item.put("email", r.get("Email"));
            item.put("vaiTro", r.get("VaiTro"));
            item.put("trangThai", r.get("TrangThai"));
            item.put("maKH", r.get("MaKH"));
            item.put("hoTen", r.get("HoTen") != null ? r.get("HoTen") : r.get("Email"));
            item.put("sdt", r.get("SDT"));
            result.add(item);
        }
        return ResponseEntity.ok(result);
    }

    @PutMapping("/users/{maTK}/toggle-lock")
    public ResponseEntity<?> toggleLock(@PathVariable String maTK) {
        Optional<TaiKhoan> opt = taiKhoanRepository.findById(maTK);
        if (opt.isEmpty()) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND)
                    .body(Map.of("message", "Kh\u00f4ng t\u00ecm th\u1ea5y t\u00e0i kho\u1ea3n " + maTK));
        }
        TaiKhoan tk = opt.get();
        boolean currentlyLocked = "BI_KHOA".equalsIgnoreCase(tk.getTrangThai())
                || "KHOA".equalsIgnoreCase(tk.getTrangThai());
        String nextStatus = currentlyLocked ? "HOAT_DONG" : "BI_KHOA";
        tk.setTrangThai(nextStatus);
        taiKhoanRepository.save(tk);

        return ResponseEntity.ok(Map.of(
                "maTK", tk.getMaTK(),
                "email", tk.getEmail(),
                "vaiTro", tk.getVaiTro(),
                "trangThai", tk.getTrangThai(),
                "message", currentlyLocked ? "M\u1edf kh\u00f3a t\u00e0i kho\u1ea3n th\u00e0nh c\u00f4ng" : "Kh\u00f3a t\u00e0i kho\u1ea3n th\u00e0nh c\u00f4ng"
        ));
    }
}
