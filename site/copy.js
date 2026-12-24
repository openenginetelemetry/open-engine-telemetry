// The specification: a button that copies each example. The page reads without it.
if (navigator.clipboard) for (const block of document.querySelectorAll('.block')) {
  const button = document.createElement('button');
  let timer;
  button.type = 'button';
  button.textContent = 'Copy';
  button.setAttribute('aria-live', 'polite');
  button.addEventListener('click', async () => {
    button.textContent = await navigator.clipboard.writeText(block.querySelector('pre').textContent).then(() => 'Copied', () => 'Couldn’t copy');
    clearTimeout(timer);
    timer = setTimeout(() => { button.textContent = 'Copy'; }, 2000);
  });
  block.firstElementChild.append(button);
}
