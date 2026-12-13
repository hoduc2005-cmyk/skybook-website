package com.skybook.entity;

import jakarta.persistence.*;

@Entity
@Table(name = "TAI_KHOAN")
public class TaiKhoan {
    @Id
    @Column(name = "MaTK", length = 10)
    private String maTK;

    @Column(name = "Email", unique = true, nullable = false)
    private String email;

    @Column(name = "MatKhau", nullable = false)
    private String matKhau;

    @Column(name = "VaiTro", nullable = false)
    private String vaiTro;

    @Column(name = "TrangThai", nullable = false)
    private String trangThai;

    @Column(name = "MaOTP", length = 6)
    private String maOTP;

    public String getMaTK() { return maTK; }
    public void setMaTK(String maTK) { this.maTK = maTK; }
    public String getEmail() { return email; }
    public void setEmail(String email) { this.email = email; }
    public String getMatKhau() { return matKhau; }
    public void setMatKhau(String matKhau) { this.matKhau = matKhau; }
    public String getVaiTro() { return vaiTro; }
    public void setVaiTro(String vaiTro) { this.vaiTro = vaiTro; }
    public String getTrangThai() { return trangThai; }
    public void setTrangThai(String trangThai) { this.trangThai = trangThai; }
    public String getMaOTP() { return maOTP; }
    public void setMaOTP(String maOTP) { this.maOTP = maOTP; }
}
