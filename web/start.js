// Independent of the application bundle. Reloading keeps deep links intact.
document.querySelector('#starting a')?.addEventListener('click',event=>{
  event.preventDefault();
  location.reload();
});
const status=document.querySelector('#starting span');
if(status)status.textContent='Taking longer than usual?';
