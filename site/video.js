// Plays the video in place of its picture. Nothing of it loads before that, and without this the link opens the file.
document.querySelector('.film')?.addEventListener('click', (e) => {
  if (e.ctrlKey || e.metaKey || e.shiftKey) return;
  e.preventDefault();
  const link = e.currentTarget, video = document.createElement('video'), captions = document.createElement('track');
  Object.assign(captions, { kind: 'captions', src: 'explainer.vtt', srclang: 'en', label: 'English', default: true });
  Object.assign(video, { className: 'film', controls: true, playsInline: true, poster: link.querySelector('img').src, src: link.href, width: 1920, height: 1080 });
  video.setAttribute('aria-label', 'Why share a format?');
  video.append(captions);
  link.replaceWith(video);
  video.focus();
  // If the browser won't start it by itself, its own play button does.
  video.play().catch(() => {});
});
