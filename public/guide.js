const menu = document.querySelector('#menu');
const navigation = menu.closest('nav');

function closeMenu() {
  menu.setAttribute('aria-expanded', 'false');
}

menu.addEventListener('click', () => {
  menu.setAttribute('aria-expanded', String(menu.getAttribute('aria-expanded') !== 'true'));
});
document.addEventListener('click', event => {
  if (!menu.contains(event.target)) closeMenu();
});
navigation.addEventListener('focusout', event => {
  if (!navigation.contains(event.relatedTarget)) closeMenu();
});
navigation.addEventListener('keydown', event => {
  if (event.key === 'Escape') {
    closeMenu();
    menu.focus();
  }
});
