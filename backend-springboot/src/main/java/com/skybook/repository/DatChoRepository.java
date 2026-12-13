package com.skybook.repository;

import com.skybook.entity.DatCho;
import org.springframework.data.jpa.repository.JpaRepository;
import java.time.LocalDateTime;
import java.util.List;

public interface DatChoRepository extends JpaRepository<DatCho, String> {
    List<DatCho> findByMaKH(String maKH);
    List<DatCho> findByTrangThaiAndHanThanhToanBefore(String trangThai, LocalDateTime now);
}
