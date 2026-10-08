import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';

function buildFullEmail(bodyHtml, lang) {
  const dividerUrl = new URL('/images/email-divider.png', window.location.origin).href;
  const subtitle = lang === 'pt' ? 'Diagnóstico de Maturidade' : 'Maturity Assessment';

  return `<!DOCTYPE html>
<html lang="${lang === 'en' ? 'en' : 'pt'}">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  </head>
  <body style="margin:0;padding:0;font-family:Arial,Helvetica,sans-serif;background:#eef1f5;">
    <table width="100%" cellpadding="0" cellspacing="0" style="background:#eef1f5;padding:24px 0;">
      <tr>
        <td align="center">
          <table width="600" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 2px 8px rgba(0,0,0,0.08);">
            <tr><td colspan="2" bgcolor="#172C6C" style="background-color:#172C6C;padding:32px 40px;text-align:center;">
                <div style="font-size:22px;font-weight:bold;color:#ffffff;">Oramix Assessment Platform</div>
                <div style="font-size:13px;color:#ffffff;opacity:0.9;margin-top:4px;">${subtitle}</div>
            </td></tr>
            <tr>
              <td colspan="2" style="padding:36px 40px;color:#2c3e50;font-size:13px;line-height:1.6;">
                ${bodyHtml}
              </td>
            </tr>
            <tr>
              <td colspan=2>
                <img src="${dividerUrl}" width="600" style="width:600px; max-width:100%; height:auto; border:0; display:block; outline:none" alt="">
              </td>
            </tr>
            <tr>
              <td style="line-height:1.1; vertical-align:top; width:300px">
                <div style="line-height:1.2; font-size:12px; color:rgb(64,64,64)">
                  <span style="color: inherit; background-color: inherit; margin:10px;">
                    <a href="tel:+351214239345">+ 351 214 239 345</a>
                  </span>
                  <br>
                  <span style="color: inherit">
                    <a href="mailto:marketing@oramix.pt" target="_blank" title="mailto:marketing@oramix.pt" style="color:#0000EE; margin:10px"><u>marketing@oramix.pt</u></a>
                  </span>
                  <br>
                  <span style="color: inherit">
                    <a href="https://www.oramix.pt" style="color:#0000EE; margin:10px"><u>www.oramix.pt</u></a>
                  </span>
                </div>
              </td>
              <td align="right" style="line-height:1.1; vertical-align:top; width:300px">
                <span style="font-size:14px; color:rgb(4,95,180)">
                  <a href="https://www.oramix.pt" style="color:rgb(4,95,180); display:block; margin-right:0px; min-width:100%" title="">
                    <img src="https://content.app-us1.com/cdn-cgi/image/fit=scale-down,format=auto,onerror=redirect,width=650,dpr=2/kLEJ7/2021/11/24/1fff96ef-c815-4fa9-8607-5e661074d02a.png?r=1922683658" alt="Oramix" width="121" style="width:121px; max-width:100%; border:0; display:block; outline:none; margin-right:10px" tabindex="0"></a></span>
              </td>
            </tr>
            <tr style="background-color:#172C6C;">
              <td colspan="2" bgcolor="#172C6C" style="background-color:#172C6C;line-height:1.1; vertical-align:top">
                <div style="text-align:center; line-height:1; margin:0px; font-family:&quot;Open Sans&quot;,Roboto,&quot;San Francisco&quot;,Helvetica,Arial,sans-serif; font-size:10px; color:rgb(255,255,255)">
                  <span style="font-weight:700"><br>Oramix - Sistemas de Informação, SA</span>
                  <span style="color:rgb(255,153,0); font-weight:700">&nbsp;|</span>
                  <span style="font-weight:700"> <a href="https://www.oramix.pt/politica-privacidade/" target="_blank" style="color:rgb(255,255,255); margin:0px" title="Política de Privacidade"><u>Política de Privacidade</u></a></span>
                </div>
                <div><br></div>
                <div style="text-align:center; line-height:1; margin:0px; font-family:&quot;Open Sans&quot;,Roboto,&quot;San Francisco&quot;,Helvetica,Arial,sans-serif; font-size:10px; color:rgb(255,255,255)">Recebeu este email porque está registado na base de dados da Oramix. Os seus dados foram-nos fornecidos no âmbito da relação comercial estabelecida ou de comunicações prévias de marketing. De acordo com o Regulamento Geral de Proteção de Dados (RGPD) (Regulamento (UE) 2016/679), pode a qualquer momento usufruir dos direitos previstos no mesmo submetendo um pedido escrito para <a href="mailto:rgpd@oramix.pt" target="_blank" title="Enviar email" style="color:rgb(255,255,255); margin:0px"><u>rgpd@oramix.pt</u></a>.
                </div>
                <br>
              </div>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export default function EmailPreviewDialog({ open, onClose, bodyHtml, lang }) {
  const fullHtml = bodyHtml ? buildFullEmail(bodyHtml, lang) : '';

  return (
    <Dialog open={open} onOpenChange={(value) => !value && onClose()}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-hidden flex flex-col p-0">
        <DialogHeader className="px-5 py-3 border-b">
          <DialogTitle className="text-sm">Preview HTML - {lang === 'pt' ? 'Português' : 'English'}</DialogTitle>
        </DialogHeader>
        <div className="flex-1 overflow-y-auto bg-gray-100 p-4">
          <iframe
            srcDoc={fullHtml}
            title="Email Preview"
            sandbox=""
            className="w-full bg-white rounded-lg shadow-sm"
            style={{ minHeight: '500px', border: 'none' }}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}
