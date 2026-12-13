package com.skybook.repository;

import com.skybook.entity.ChuyenBay;
import org.springframework.data.jpa.repository.JpaRepository;
import java.util.List;

public interface ChuyenBayRepository extends JpaRepository<ChuyenBay, String> {
    List<ChuyenBay> findByMaSBDiAndMaSBDen(String maSBDi, String maSBDen);
}
