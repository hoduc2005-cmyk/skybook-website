package com.skybook.entity;

import jakarta.persistence.*;
import java.math.BigDecimal;
import java.time.LocalDateTime;

@Entity
@Table(name = "GHE_NGOI")
public class GheNgoi {
    @Id
    @Column(name = "MaGhe", length = 15)
    private String maGhe;

    @Column(name = "MaCB", nullable = false)
    private String maCB;

    @Column(name = "SoGhe", nullable = false)
    private String soGhe;

    @Column(name = "HangGhe", nullable = false)
    private String hangGhe;

    @Column(name = "PhuThu", nullable = false)
    private BigDecimal phuThu;

    @Column(name = "TrangThaiGhe", nullable = false)
    private String trangThaiGhe;

    @Column(name = "HanGiuCho")
    private LocalDateTime hanGiuCho;

    public String getMaGhe() { return maGhe; }
    public void setMaGhe(String maGhe) { this.maGhe = maGhe; }
    public String getMaCB() { return maCB; }
    public void setMaCB(String maCB) { this.maCB = maCB; }
    public String getSoGhe() { return soGhe; }
    public void setSoGhe(String soGhe) { this.soGhe = soGhe; }
    public String getHangGhe() { return hangGhe; }
    public void setHangGhe(String hangGhe) { this.hangGhe = hangGhe; }
    public BigDecimal getPhuThu() { return phuThu; }
    public void setPhuThu(BigDecimal phuThu) { this.phuThu = phuThu; }
    public String getTrangThaiGhe() { return trangThaiGhe; }
    public void setTrangThaiGhe(String trangThaiGhe) { this.trangThaiGhe = trangThaiGhe; }
    public LocalDateTime getHanGiuCho() { return hanGiuCho; }
    public void setHanGiuCho(LocalDateTime hanGiuCho) { this.hanGiuCho = hanGiuCho; }
}
