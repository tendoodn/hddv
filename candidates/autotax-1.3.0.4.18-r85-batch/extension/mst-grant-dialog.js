/* AutoTax: actionable MST grant dialog, shared by Add-on tax sign-in and scan. */
(()=>{
'use strict';
const valid=value=>{
 const number=String(value||'').replace(/\D/g,'');
 return /^(?:\d{10}|\d{12}|\d{13})$/.test(number)?number:'';
};
function open(mst){
 const number=valid(mst);
 if(!number)return false;
 const dialog=document.getElementById('autotaxMstPermissionDialog');
 const label=document.getElementById('autotaxMstPermissionText');
 const link=document.getElementById('autotaxMstPermissionLink');
 if(!dialog||!label||!link)return false;
 label.textContent='MST '+number+' chưa được cấp quyền tra cứu bằng gói MST. '+
  'Mở Thông tin tài khoản để chọn và lưu MST được phép nếu còn hạn mức.';
 link.href='https://tracuuhoadon.top/user/?panel=mst&mst='+encodeURIComponent(number);
 link.setAttribute('aria-label','Mở danh sách MST để cấp quyền cho '+number);
 if(!dialog.open)dialog.showModal();
 return true;
}
window.AutoTaxMstGrantDialog=open;
document.getElementById('autotaxMstPermissionClose')?.addEventListener('click',()=>{
 const dialog=document.getElementById('autotaxMstPermissionDialog');
 if(dialog?.open)dialog.close();
});
})();