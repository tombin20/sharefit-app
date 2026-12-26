# ShareFit v2 (Android APK + OTA Auto-Update)

Ứng dụng Android **ShareFit** hoàn toàn mới, lưu trữ cục bộ siêu nhẹ, theo dõi đi bộ GPS bản đồ tối, đồng bộ Google Drive, chia sẻ nhóm bằng mã mời và cập nhật trực tiếp trong app (OTA) qua GitHub Releases.

## Tính năng chính
1. **Đi bộ GPS liên tục (MapMyWalk style):**
   - Bản đồ tối trực quan, chạy ngầm bằng Android Foreground Service + WakeLock + cảm biến đếm bước phần cứng.
   - Đo liên tục **Quãng đường (km)**, **Thời gian**, **Avg Pace (min/km)**, **Steps**, **Calories**, **El. Gain (m)**.
   - Màn hình **Summary** hiển thị bản đồ lộ trình màu hồng nổi bật (điểm bắt đầu xanh, điểm kết thúc đỏ) + đầy đủ thống kê + thích & bình luận.
   - Tích hợp vào **Lịch trang chủ** (bấm ngày xem cả bài đăng & buổi đi bộ), **Bảng xếp hạng Đi bộ** và **Kỷ lục** (*Đi bộ xa nhất*, *Đi bộ lâu nhất* — bấm vào xem bản đồ & thống kê chi tiết).
2. **Lưu trực tiếp trên app siêu nhẹ:**
   - Tự động nén ảnh sang định dạng WebP (tối đa 1080px, ~50–120KB/ảnh) + thumbnail 260px lưu ngay trong bộ nhớ ứng dụng (IndexedDB).
3. **Đồng bộ tự động Google Drive (`drive.file`):**
   - Tạo thư mục `ShareFit Data` trên Google Drive cá nhân, tự thêm & xoá ảnh/dữ liệu khi bạn thêm/xoá bài.
4. **Chia sẻ nhóm bằng mã mời (Groups):**
   - Tạo nhóm nhận mã 6 ký tự; bạn bè nhập mã để cùng xem bài đăng, story 24h, chuỗi tập, kỷ lục, lộ trình đi bộ GPS và biểu đồ cân nặng/BMI.
5. **Cập nhật OTA trong app qua GitHub Releases:**
   - Mỗi lần nâng `version` trong `app/package.json` và push lên `main`, GitHub Actions tự build APK + `web-bundle.zip` + `version.json`.
   - App tự báo có phiên bản mới: chọn **Cập nhật ngay** để tải & áp dụng trực tiếp trong app (không tải rác file APK), hoặc **Bỏ qua** để tiếp tục dùng bình thường.

## Cấu trúc dự án
- `app/`: Source code ứng dụng ShareFit v2 (Vite + Leaflet + Capacitor Android + Custom Java plugins `WalkTrackerPlugin`, `WalkTrackingService`, `OtaUpdaterPlugin`).
- `sync-server/`: Cloudflare Worker + D1 độc lập mới tinh (tuỳ chọn deploy nếu muốn đồng bộ nhóm đa thiết bị & Google Auth).
- `.github/workflows/build-release.yml`: Tự động build Android APK & xuất bản OTA Release trên GitHub.
