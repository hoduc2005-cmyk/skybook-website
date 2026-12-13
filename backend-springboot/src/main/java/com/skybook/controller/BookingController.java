package com.skybook.controller;

import com.skybook.entity.DatCho;
import com.skybook.entity.GheNgoi;
import com.skybook.repository.DatChoRepository;
import com.skybook.service.BookingService;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/bookings")
public class BookingController {

    private final BookingService bookingService;
    private final DatChoRepository datChoRepo;

    public BookingController(BookingService bookingService, DatChoRepository datChoRepo) {
        this.bookingService = bookingService;
        this.datChoRepo = datChoRepo;
    }

    @PostMapping("/hold-seat/{maGhe}")
    public ResponseEntity<GheNgoi> holdSeat(@PathVariable String maGhe) {
        return ResponseEntity.ok(bookingService.holdSeat(maGhe));
    }

    @PostMapping
    public ResponseEntity<DatCho> createBooking(@RequestBody Map<String, Object> payload) {
        String maKH = payload.get("maKH").toString();
        String maGhe = payload.get("maGhe").toString();
        BigDecimal tongTien = new BigDecimal(payload.get("tongTien").toString());
        String maGG = payload.get("maGG") != null ? payload.get("maGG").toString() : null;
        return ResponseEntity.ok(bookingService.createBooking(maKH, maGhe, tongTien, maGG));
    }

    @PostMapping("/{maDatCho}/pay")
    public ResponseEntity<DatCho> payBooking(
            @PathVariable String maDatCho,
            @RequestBody Map<String, String> payload) {
        return ResponseEntity.ok(bookingService.confirmPayment(maDatCho, payload.get("maGhe")));
    }

    @GetMapping
    public List<DatCho> getAllBookings() {
        return datChoRepo.findAll();
    }
}
