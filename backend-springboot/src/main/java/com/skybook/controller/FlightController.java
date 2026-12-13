package com.skybook.controller;

import com.skybook.entity.ChuyenBay;
import com.skybook.entity.GheNgoi;
import com.skybook.repository.ChuyenBayRepository;
import com.skybook.repository.GheNgoiRepository;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.List;

/**
 * =========================================================================
 * CONTROLLER CHUYẾN BAY & SƠ ĐỒ GHẾ — ĐƯỜNG DẪN GỐC: /api/flights
 * Chức năng:
 *  1. Tìm kiếm chuyến bay theo sân bay đi/đến (hoặc lấy toàn bộ chuyến bay).
 *  2. Lấy danh sách ghế ngồi của một chuyến bay cụ thể để vẽ sơ đồ khoang máy bay.
 *  3. Thêm chuyến bay mới (chỉ dành cho tài khoản Quản trị viên - QUAN_TRI).
 * =========================================================================
 */
@RestController
@RequestMapping("/api/flights")
public class FlightController {

    private final ChuyenBayRepository cbRepo;
    private final GheNgoiRepository gheRepo;

    public FlightController(ChuyenBayRepository cbRepo, GheNgoiRepository gheRepo) {
        this.cbRepo = cbRepo;
        this.gheRepo = gheRepo;
    }

    // PHẦN 1: Tìm kiếm chuyến bay theo sân bay đi (from) và sân bay đến (to)
    @GetMapping
    public List<ChuyenBay> searchFlights(
            @RequestParam(required = false) String from,
            @RequestParam(required = false) String to) {
        if (from != null && to != null && !from.isBlank() && !to.isBlank()) {
            return cbRepo.findByMaSBDiAndMaSBDen(from, to);
        }
        return cbRepo.findAll();
    }

    // PHẦN 2: Lấy danh sách ghế ngồi (Trống / Đã đặt / Thương gia) theo mã chuyến bay
    @GetMapping("/{maCB}/seats")
    public List<GheNgoi> getSeats(@PathVariable String maCB) {
        return gheRepo.findByMaCB(maCB);
    }

    // PHẦN 3: Thêm chuyến bay mới vào CSDL (yêu cầu quyền QUAN_TRI)
    @PostMapping
    @PreAuthorize("hasRole('QUAN_TRI')")
    public ResponseEntity<ChuyenBay> createFlight(@RequestBody ChuyenBay cb) {
        return ResponseEntity.ok(cbRepo.save(cb));
    }
}
