// Restore the saved appearance before the first styled paint.
try {
  document.documentElement.dataset.yhuAppearance = localStorage.getItem('yhu.web.appearance') === 'bright' ? 'bright' : 'dark'
} catch {
  document.documentElement.dataset.yhuAppearance = 'dark'
}
