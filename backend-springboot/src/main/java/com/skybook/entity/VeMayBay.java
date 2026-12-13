package com.skybook.entity;

import jakarta.persistence.*;
import java.math.BigDecimal;

@Entity
@Table(name = "VE_MAY_BAY")
public class VeMayBay {
    @Id
    @Column(name = "MaVe", length = 12)
    private String maVe;

    @Column(name = "MaDatCho", nullable = false)
    private String maDatCho;

    @Column(name = "MaCB", nullable = false)
    private String maCB;

    @Column(name = "MaHK", nullable = false)
    private String maHK;

    @Column(name = "MaGhe", nullable = false)
    private String maGhe;

    @Column(name = "LoaiVe", nullable = false)
    private String loaiVe;

    @Column(name = "GiaVe", nullable = false)
    private BigDecimal giaVe;

    @Column(name = "TrangThaiVe", nullable = false)
    private String trangThaiVe;

    public String getMaVe() { return maVe; }
    public void setMaVe(String maVe) { this.maVe = maVe; }
    public String getMaDatCho() { return maDatCho; }
    public void setMaDatCho(String maDatCho) { this.maDatCho = maDatCho; }
    public String getMaCB() { return maCB; }
    public void setMaCB(String maCB) { this.maCB = maCB; }
    public String getMaHK() { return maHK; }
    public void setMaHK(String maHK) { this.maHK = maHK; }
    public String getMaGhe() { return maGhe; }
    public void setMaGhe(String maGhe) { this.maGhe = maGhe; }
    public String getLoaiVe() { return loaiVe; }
    public void setLoaiVe(String loaiVe) { this.loaiVe = loaiVe; }
    public BigDecimal getGiaVe() { return giaVe; }
    public void setGiaVe(BigDecimal giaVe) { this.giaVe = giaVe; }
    public String getTrangThaiVe() { return trangThaiVe; }
    public void setTrangThaiVe(String trangThaiVe) { this.trangThaiVe = trangThaiVe; }
}
