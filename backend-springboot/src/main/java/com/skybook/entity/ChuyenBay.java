package com.skybook.entity;

import jakarta.persistence.*;
import java.math.BigDecimal;
import java.time.LocalDateTime;

@Entity
@Table(name = "CHUYEN_BAY")
public class ChuyenBay {
    @Id
    @Column(name = "MaCB", length = 10)
    private String maCB;

    @Column(name = "MaHang", nullable = false)
    private String maHang;

    @Column(name = "MaSBDi", nullable = false)
    private String maSBDi;

    @Column(name = "MaSBDen", nullable = false)
    private String maSBDen;

    @Column(name = "ThoiGianKhoiHanh", nullable = false)
    private LocalDateTime thoiGianKhoiHanh;

    @Column(name = "ThoiGianHaCanh", nullable = false)
    private LocalDateTime thoiGianHaCanh;

    @Column(name = "GiaVe", nullable = false)
    private BigDecimal giaVe;

    @Column(name = "TrangThai", nullable = false)
    private String trangThai;

    public String getMaCB() { return maCB; }
    public void setMaCB(String maCB) { this.maCB = maCB; }
    public String getMaHang() { return maHang; }
    public void setMaHang(String maHang) { this.maHang = maHang; }
    public String getMaSBDi() { return maSBDi; }
    public void setMaSBDi(String maSBDi) { this.maSBDi = maSBDi; }
    public String getMaSBDen() { return maSBDen; }
    public void setMaSBDen(String maSBDen) { this.maSBDen = maSBDen; }
    public LocalDateTime getThoiGianKhoiHanh() { return thoiGianKhoiHanh; }
    public void setThoiGianKhoiHanh(LocalDateTime t) { this.thoiGianKhoiHanh = t; }
    public LocalDateTime getThoiGianHaCanh() { return thoiGianHaCanh; }
    public void setThoiGianHaCanh(LocalDateTime t) { this.thoiGianHaCanh = t; }
    public BigDecimal getGiaVe() { return giaVe; }
    public void setGiaVe(BigDecimal giaVe) { this.giaVe = giaVe; }
    public String getTrangThai() { return trangThai; }
    public void setTrangThai(String trangThai) { this.trangThai = trangThai; }
}
