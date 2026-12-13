package com.skybook.repository;

import com.skybook.entity.GheNgoi;
import org.springframework.data.jpa.repository.JpaRepository;
import java.time.LocalDateTime;
import java.util.List;

public interface GheNgoiRepository extends JpaRepository<GheNgoi, String> {
    List<GheNgoi> findByMaCB(String maCB);
    List<GheNgoi> findByTrangThaiGheAndHanGiuChoBefore(String trangThaiGhe, LocalDateTime now);
}
