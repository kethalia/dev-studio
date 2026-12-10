const byId = id => document.getElementById(id);
function element(tag, value = '', className = '') {
  const node = document.createElement(tag);
  node.textContent = value;
  if (className) node.className = className;
  return node;
}

function actionButton(label, action, className = '') {
  const button = element('button', label, className);
  button.type = 'button';
  button.onclick = action;
  return button;
}

function errorMessage(error) {
  return error.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
}

function showPage(name) {
  for (const item of document.querySelectorAll('nav button')) {
    const active = item.dataset.page === name;
    if (active) item.setAttribute('aria-current', 'page');
    else item.removeAttribute('aria-current');
    byId(item.dataset.page).hidden = !active;
  }
}

for (const button of document.querySelectorAll('nav button')) {
  button.onclick = () => showPage(button.dataset.page);
}
