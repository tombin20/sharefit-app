// Pure in-memory lightweight WebP compressor — ZERO persistent local image storage bloat!
// Images are compressed on the fly and uploaded directly to the user's Google Drive.

const supportsWebP = (() => {
  try {
    const c = document.createElement('canvas');
    c.width = c.height = 1;
    return c.toDataURL('image/webp').startsWith('data:image/webp');
  } catch (e) {
    return false;
  }
})();

export function compressImageToWebP(fileOrBlob, maxDim = 1080, quality = 0.74) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(fileOrBlob);
    const img = new Image();
    let done = false;
    const finish = (res) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      URL.revokeObjectURL(url);
      resolve(res);
    };
    const timer = setTimeout(
      () => finish({ blob: fileOrBlob, origSize: fileOrBlob.size || 0, newSize: fileOrBlob.size || 0 }),
      15000
    );
    img.onerror = () => finish({ blob: fileOrBlob, origSize: fileOrBlob.size || 0, newSize: fileOrBlob.size || 0 });
    img.onload = async () => {
      try {
        const W = img.naturalWidth || img.width;
        const H = img.naturalHeight || img.height;
        const mime = supportsWebP ? 'image/webp' : 'image/jpeg';
        const k = Math.min(1, maxDim / Math.max(W, H));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(W * k));
        c.height = Math.max(1, Math.round(H * k));
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        const blob = await new Promise((r) => c.toBlob((b) => r(b || fileOrBlob), mime, quality));
        finish({ blob, origSize: fileOrBlob.size || blob.size, newSize: blob.size });
      } catch (e) {
        finish({ blob: fileOrBlob, origSize: fileOrBlob.size || 0, newSize: fileOrBlob.size || 0 });
      }
    };
    img.src = url;
  });
}

export function formatBytes(bytes) {
  if (!bytes || bytes < 1024) return (bytes || 0) + ' B';
  if (bytes < 1048576) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / 1048576).toFixed(2) + ' MB';
}
