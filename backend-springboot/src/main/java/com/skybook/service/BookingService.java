package com.skybook.service;

import com.skybook.entity.DatCho;
import com.skybook.entity.GheNgoi;
import com.skybook.repository.DatChoRepository;
import com.skybook.repository.GheNgoiRepository;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;
import java.util.UUID;

@Service
public class BookingService {

    private final GheNgoiRepository gheRepo;
    private final DatChoRepository datChoRepo;

    public BookingService(GheNgoiRepository gheRepo, DatChoRepository datChoRepo) {
        this.gheRepo = gheRepo;
        this.datChoRepo = datChoRepo;
    }

    @Transactional
    public GheNgoi holdSeat(String maGhe) {
        GheNgoi ghe = gheRepo.findById(maGhe)
                .orElseThrow(() -> new RuntimeException("Không tìm thấy ghế: " + maGhe));
        if (!"TRONG".equals(ghe.getTrangThaiGhe())) {
            throw new IllegalStateException("Ghế " + ghe.getSoGhe() + " đã có người giữ hoặc đặt!");
        }
        ghe.setTrangThaiGhe("DANG_GIU");
        ghe.setHanGiuCho(LocalDateTime.now().plusMinutes(15));
        return gheRepo.save(ghe);
    }

    @Transactional
    public DatCho createBooking(String maKH, String maGhe, BigDecimal tongTien, String maGG) {
        String pnr = "SB" + UUID.randomUUID().toString().substring(0, 6).toUpperCase();
        DatCho dc = new DatCho();
        dc.setMaDatCho(pnr);
        dc.setNgayDat(LocalDateTime.now());
        dc.setHanThanhToan(LocalDateTime.now().plusMinutes(15));
        dc.setTongTien(tongTien);
        dc.setTrangThai("CHO_THANH_TOAN");
        dc.setMaKH(maKH);
        dc.setMaGG(maGG);
        return datChoRepo.save(dc);
    }

    @Transactional
    public DatCho confirmPayment(String maDatCho, String maGhe) {
        DatCho dc = datChoRepo.findById(maDatCho)
                .orElseThrow(() -> new RuntimeException("Không tìm thấy mã đặt chỗ: " + maDatCho));
        if (!"CHO_THANH_TOAN".equals(dc.getTrangThai())) {
            throw new IllegalStateException("Đơn đặt chỗ đã hết hạn hoặc không thể thanh toán!");
        }
        dc.setTrangThai("DA_THANH_TOAN");

        GheNgoi ghe = gheRepo.findById(maGhe)
                .orElseThrow(() -> new RuntimeException("Không tìm thấy ghế"));
        ghe.setTrangThaiGhe("DA_DAT");
        ghe.setHanGiuCho(null);
        gheRepo.save(ghe);

        return datChoRepo.save(dc);
    }

    // Bảo vệ vé đã thanh toán thành công: Không cho phép tự ý hủy hoặc xóa
    @Transactional
    public void cancelUnpaidBooking(String maDatCho) {
        DatCho dc = datChoRepo.findById(maDatCho)
                .orElseThrow(() -> new RuntimeException("Không tìm thấy mã đặt chỗ: " + maDatCho));
        if ("DA_THANH_TOAN".equals(dc.getTrangThai())) {
            throw new IllegalStateException("Vé đã thanh toán thành công, không được phép tự ý hủy hoặc xóa!");
        }
        dc.setTrangThai("DA_HUY");
        datChoRepo.save(dc);
    }

    // Tự động hủy đơn chưa thanh toán sau 15 phút và giải phóng ghế hết hạn giữ chỗ
    @Scheduled(fixedRate = 30000)
    @Transactional
    public void autoCancelExpiredBookingsAndSeats() {
        LocalDateTime now = LocalDateTime.now();

        List<DatCho> expiredBookings = datChoRepo.findByTrangThaiAndHanThanhToanBefore("CHO_THANH_TOAN", now);
        for (DatCho dc : expiredBookings) {
            dc.setTrangThai("HET_HAN");
            datChoRepo.save(dc);
        }

        List<GheNgoi> expiredSeats = gheRepo.findByTrangThaiGheAndHanGiuChoBefore("DANG_GIU", now);
        for (GheNgoi ghe : expiredSeats) {
            ghe.setTrangThaiGhe("TRONG");
            ghe.setHanGiuCho(null);
            gheRepo.save(ghe);
        }
    }
}
