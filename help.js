const error = new URLSearchParams(location.search).get('error');
if (error) document.querySelector('#message').textContent = error;
