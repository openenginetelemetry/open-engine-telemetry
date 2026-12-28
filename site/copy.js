// Copies a block of code from the button at its top. The page reads without it.
const said = document.createElement('p');
said.className = 'unseen';
said.setAttribute('role', 'status');
document.body.append(said);

const timers = new WeakMap();
document.addEventListener('click', async (e) => {
  const button = e.target.closest('.copy');
  if (!button) return;
  const block = button.closest('.block'), code = [...block.querySelectorAll('code')];
  try {
    await navigator.clipboard.writeText(code.map((c) => c.textContent).join('\n'));
    said.textContent = 'Copied';
    button.classList.add('done');
    clearTimeout(timers.get(button));
    timers.set(button, setTimeout(() => { button.classList.remove('done'); said.textContent = ''; }, 2000));
  } catch {
    // The browser won't let a page copy: select the code instead, ready to copy by hand.
    getSelection().selectAllChildren(block.lastElementChild);
    said.textContent = 'Couldn’t copy. The code is selected.';
  }
});
