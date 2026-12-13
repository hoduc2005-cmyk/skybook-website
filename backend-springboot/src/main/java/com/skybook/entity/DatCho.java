package com.skybook.entity;

import jakarta.persistence.*;
import java.math.BigDecimal;
import java.time.LocalDateTime;

@Entity
@Table(name = "DAT_CHO")
public class DatCho {
    @Id
    @Column(name = "MaDatCho", length = 10)
    private String maDatCho;

    @Column(name = "NgayDat", nullable = false)
    private LocalDateTime ngayDat;

    @Column(name = "HanThanhToan", nullable = false)
    private LocalDateTime hanThanhToan;

    @Column(name = "TongTien", nullable = false)
    private BigDecimal tongTien;

    @Column(name = "TrangThai", nullable = false)
    private String trangThai;

    @Column(name = "MaKH", nullable = false)
    private String maKH;

    @Column(name = "MaGG")
    private String maGG;

    public String getMaDatCho() { return maDatCho; }
    public void setMaDatCho(String maDatCho) { this.maDatCho = maDatCho; }
    public LocalDateTime getNgayDat() { return ngayDat; }
    public void setNgayDat(LocalDateTime ngayDat) { this.ngayDat = ngayDat; }
    public LocalDateTime getHanThanhToan() { return hanThanhToan; }
    public void setHanThanhToan(LocalDateTime hanThanhToan) { this.hanThanhToan = hanThanhToan; }
    public BigDecimal getTongTien() { return tongTien; }
    public void setTongTien(BigDecimal tongTien) { this.tongTien = tongTien; }
    public String getTrangThai() { return trangThai; }
    public void setTrangThai(String trangThai) { this.trangThai = trangThai; }
    public String getMaKH() { return maKH; }
    public void setMaKH(String maKH) { this.maKH = maKH; }
    public String getMaGG() { return maGG; }
    public void setMaGG(String maGG) { this.maGG = maGG; }
}
