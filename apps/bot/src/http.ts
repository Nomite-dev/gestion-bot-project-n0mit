import { createHmac, timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { prisma } from '@nomite/database';
import { decryptSecret, encryptSecret } from '@nomite/core';
import type { BotRunner } from './bots';
import { COMMANDS } from './commands';

export interface ServerOptions {
  port: number;
  adminToken?: string;
  encryptionKey?: string;
  deployHookUrl?: string;
  bots: BotRunner;
  health: () => { ok: boolean; guilds: number; pingMs: number; modules: Array<{ id: string; version: string; cut: boolean }> };
}

interface Ev { at: number; level: 'info' | 'ok' | 'error'; text: string }
const events: Ev[] = [];
function log(level: Ev['level'], text: string) {
  events.unshift({ at: Date.now(), level, text });
  if (events.length > 200) events.pop();
  void prisma.botEvent.create({ data: { kind: level, message: text } }).catch(() => {});
}

const APP_CSS = Buffer.from('Kntib3gtc2l6aW5nOmJvcmRlci1ib3h9Ym9keXttYXJnaW46MDtmb250LWZhbWlseTpzeXN0ZW0tdWksLWFwcGxlLXN5c3RlbSxTZWdvZSBVSSxzYW5zLXNlcmlmO2JhY2tncm91bmQ6IzBiMGQxMjtjb2xvcjojZTdlYWYzfWF7Y29sb3I6IzdhYTJmZn1oZWFkZXJ7ZGlzcGxheTpmbGV4O2FsaWduLWl0ZW1zOmNlbnRlcjtnYXA6MTJweDtwYWRkaW5nOjE2cHggMjBweDtib3JkZXItYm90dG9tOjFweCBzb2xpZCAjMWIyMDI5O3Bvc2l0aW9uOnN0aWNreTt0b3A6MDtiYWNrZ3JvdW5kOiMwYjBkMTI7ei1pbmRleDo1fWhlYWRlciBoMXtmb250LXNpemU6MTdweDttYXJnaW46MDtmb250LXdlaWdodDo2NTB9aGVhZGVyIC5zcHtmbGV4OjF9LnBpbGx7Zm9udC1zaXplOjEycHg7cGFkZGluZzo0cHggOXB4O2JvcmRlci1yYWRpdXM6OTk5cHg7Ym9yZGVyOjFweCBzb2xpZCAjMjYzMDNjO2JhY2tncm91bmQ6IzEyMTYxZDtjb2xvcjojOWZiMGMzfS5waWxsLm9ue2JvcmRlci1jb2xvcjojMWY1YzNhO2JhY2tncm91bmQ6IzBmMjQxOTtjb2xvcjojNWZlMDhhfW1haW57cGFkZGluZzoxOHB4IDIwcHggNjBweDttYXgtd2lkdGg6MTEwMHB4O21hcmdpbjowIGF1dG99aDJ7Zm9udC1zaXplOjEzcHg7dGV4dC10cmFuc2Zvcm06dXBwZXJjYXNlO2xldHRlci1zcGFjaW5nOi44cHg7Y29sb3I6IzdjODc5ODttYXJnaW46MjZweCAwIDEwcHh9LmdyaWR7ZGlzcGxheTpncmlkO2dyaWQtdGVtcGxhdGUtY29sdW1uczpyZXBlYXQoYXV0by1maWxsLG1pbm1heCgyODBweCwxZnIpKTtnYXA6MTJweH0uY2FyZHtib3JkZXI6MXB4IHNvbGlkICMxYjIwMjk7YmFja2dyb3VuZDojMTAxNDE5O2JvcmRlci1yYWRpdXM6MTJweDtwYWRkaW5nOjE0cHh9LmNhcmQgaDN7bWFyZ2luOjAgMCA0cHg7Zm9udC1zaXplOjE1cHh9LnN1Yntmb250LXNpemU6MTJweDtjb2xvcjojN2M4Nzk4O3dvcmQtYnJlYWs6YnJlYWstYWxsfS5iYWRnZXtkaXNwbGF5OmlubGluZS1ibG9jaztmb250LXNpemU6MTFweDtwYWRkaW5nOjJweCA3cHg7Ym9yZGVyLXJhZGl1czo2cHg7bWFyZ2luOjhweCA2cHggOHB4IDA7YmFja2dyb3VuZDojMTYxYjIyO2JvcmRlcjoxcHggc29saWQgIzIzMmEzNDtjb2xvcjojOWZiMGMzfS5iYWRnZS5vbntjb2xvcjojNWZlMDhhO2JvcmRlci1jb2xvcjojMWY1YzNhfS5iYWRnZS5vZmZ7Y29sb3I6I2ZmOGI3YTtib3JkZXItY29sb3I6IzVjMjYyMH0ucm93e2Rpc3BsYXk6ZmxleDtnYXA6OHB4O2ZsZXgtd3JhcDp3cmFwO21hcmdpbi10b3A6MTBweH1idXR0b24saW5wdXR7Zm9udDppbmhlcml0O3BhZGRpbmc6OXB4IDExcHg7Ym9yZGVyLXJhZGl1czo4cHg7Ym9yZGVyOjFweCBzb2xpZCAjMjYzMDNjO2JhY2tncm91bmQ6IzE1MWEyMTtjb2xvcjojZTdlYWYzfWJ1dHRvbntjdXJzb3I6cG9pbnRlcn1idXR0b24ucHJpbWFyeXtiYWNrZ3JvdW5kOiMyZjYyZjA7Ym9yZGVyLWNvbG9yOiMyZjYyZjB9YnV0dG9uLmRhbmdlcntjb2xvcjojZmY4YjdhO2JvcmRlci1jb2xvcjojNGEyMjFjfWlucHV0e2ZsZXg6MTttaW4td2lkdGg6MTIwcHh9Zm9ybS5hZGR7ZGlzcGxheTpmbGV4O2dhcDo4cHg7ZmxleC13cmFwOndyYXB9cHJle2ZvbnQtZmFtaWx5OnVpLW1vbm9zcGFjZSxNZW5sbyxtb25vc3BhY2U7Zm9udC1zaXplOjEycHg7bGluZS1oZWlnaHQ6MS41O2JhY2tncm91bmQ6IzBkMTExNztib3JkZXI6MXB4IHNvbGlkICMxYjIwMjk7Ym9yZGVyLXJhZGl1czoxMHB4O3BhZGRpbmc6MTJweDttYXgtaGVpZ2h0OjMyMHB4O292ZXJmbG93OmF1dG87d2hpdGUtc3BhY2U6cHJlLXdyYXB9LmxvZ2lue21pbi1oZWlnaHQ6MTAwdmg7ZGlzcGxheTpmbGV4O2FsaWduLWl0ZW1zOmNlbnRlcjtqdXN0aWZ5LWNvbnRlbnQ6Y2VudGVyO3BhZGRpbmc6MjBweH0ubG9naW4gLmNhcmR7d2lkdGg6MzYwcHh9LmxvZ2luIGgxe2ZvbnQtc2l6ZToxOHB4O21hcmdpbjowIDAgMTRweH0uZXJye2NvbG9yOiNmZjhiN2E7Zm9udC1zaXplOjEzcHg7bWFyZ2luLXRvcDo4cHh9CmEuYnRue2Rpc3BsYXk6aW5saW5lLWJsb2NrO3BhZGRpbmc6OXB4IDExcHg7Ym9yZGVyLXJhZGl1czo4cHg7Ym9yZGVyOjFweCBzb2xpZCAjMjYzMDNjO2JhY2tncm91bmQ6IzE1MWEyMTtjb2xvcjojZTdlYWYzO3RleHQtZGVjb3JhdGlvbjpub25lfQoudG9ne3dpZHRoOjQ0cHg7aGVpZ2h0OjI0cHg7Ym9yZGVyLXJhZGl1czo5OTlweDtib3JkZXI6MXB4IHNvbGlkICMyNjMwM2M7YmFja2dyb3VuZDojMTUxYTIxO3Bvc2l0aW9uOnJlbGF0aXZlO2N1cnNvcjpwb2ludGVyO2ZsZXg6MCAwIGF1dG99Ci50b2cgYntwb3NpdGlvbjphYnNvbHV0ZTt0b3A6MnB4O2xlZnQ6MnB4O3dpZHRoOjE4cHg7aGVpZ2h0OjE4cHg7Ym9yZGVyLXJhZGl1czo1MCU7YmFja2dyb3VuZDojN2M4Nzk4O3RyYW5zaXRpb246YWxsIC4xNXN9Ci50b2cub257Ym9yZGVyLWNvbG9yOiMxZjVjM2E7YmFja2dyb3VuZDojMGYyNDE5fQoudG9nLm9uIGJ7bGVmdDoyMnB4O2JhY2tncm91bmQ6IzVmZTA4YX0KLnN3e2Rpc3BsYXk6ZmxleDthbGlnbi1pdGVtczpjZW50ZXI7anVzdGlmeS1jb250ZW50OnNwYWNlLWJldHdlZW47Z2FwOjEwcHg7cGFkZGluZzoxMHB4IDA7Ym9yZGVyLWJvdHRvbToxcHggc29saWQgIzFiMjAyOX0KLnN3Omxhc3QtY2hpbGR7Ym9yZGVyLWJvdHRvbTowfQp0YWJsZXt3aWR0aDoxMDAlO2JvcmRlci1jb2xsYXBzZTpjb2xsYXBzZTtmb250LXNpemU6MTNweH0KdGgsdGR7dGV4dC1hbGlnbjpsZWZ0O3BhZGRpbmc6OHB4IDZweDtib3JkZXItYm90dG9tOjFweCBzb2xpZCAjMWIyMDI5fQp0aHtjb2xvcjojN2M4Nzk4O2ZvbnQtd2VpZ2h0OjUwMDtmb250LXNpemU6MTFweDt0ZXh0LXRyYW5zZm9ybTp1cHBlcmNhc2U7bGV0dGVyLXNwYWNpbmc6LjZweH0KLmt2e2Rpc3BsYXk6Z3JpZDtncmlkLXRlbXBsYXRlLWNvbHVtbnM6YXV0byAxZnI7Z2FwOjZweCAxNHB4O2ZvbnQtc2l6ZToxM3B4O21hcmdpbi10b3A6MTBweH0KLmt2IHNwYW46Zmlyc3QtY2hpbGR7Y29sb3I6IzdjODc5OH0KLm1vbm97Zm9udC1mYW1pbHk6dWktbW9ub3NwYWNlLE1lbmxvLG1vbm9zcGFjZTtmb250LXNpemU6MTJweH0KaDEgYXtjb2xvcjppbmhlcml0O3RleHQtZGVjb3JhdGlvbjpub25lfQoudG9hc3R7cG9zaXRpb246Zml4ZWQ7bGVmdDo1MCU7Ym90dG9tOjIwcHg7dHJhbnNmb3JtOnRyYW5zbGF0ZVgoLTUwJSk7YmFja2dyb3VuZDojMGYyNDE5O2JvcmRlcjoxcHggc29saWQgIzFmNWMzYTtjb2xvcjojNWZlMDhhO3BhZGRpbmc6MTBweCAxNHB4O2JvcmRlci1yYWRpdXM6MTBweDtmb250LXNpemU6MTNweDtvcGFjaXR5OjA7cG9pbnRlci1ldmVudHM6bm9uZTt0cmFuc2l0aW9uOm9wYWNpdHkgLjJzfQoudG9hc3Qub257b3BhY2l0eToxfQo=', 'base64').toString('utf8');
const APP_JS = Buffer.from('dmFyIHN0PXtvbmxpbmU6MCx0b3RhbDowLGJvdHM6W119OwpmdW5jdGlvbiBlc2ModCl7cmV0dXJuIFN0cmluZyh0PT1udWxsPycnOnQpLnJlcGxhY2UoLyYvZywnJmFtcDsnKS5yZXBsYWNlKC88L2csJyZsdDsnKS5yZXBsYWNlKC8+L2csJyZndDsnKS5yZXBsYWNlKC8iL2csJyZxdW90OycpfQpmdW5jdGlvbiBmbXRVcChzKXtpZighc3x8czwwKXJldHVybiAnLSc7dmFyIGQ9TWF0aC5mbG9vcihzLzg2NDAwKTtzLT1kKjg2NDAwO3ZhciBoPU1hdGguZmxvb3Iocy8zNjAwKTtzLT1oKjM2MDA7dmFyIG09TWF0aC5mbG9vcihzLzYwKTtpZihkPjApcmV0dXJuIGQrJyBqICcraCsnIGgnO2lmKGg+MClyZXR1cm4gaCsnIGggJytTdHJpbmcobSkucGFkU3RhcnQoMiwnMCcpO3JldHVybiBtKycgbWluJ30KZnVuY3Rpb24gYXBpKHAsb3B0KXtyZXR1cm4gZmV0Y2gocCxvcHQpLnRoZW4oZnVuY3Rpb24ocil7aWYoci5zdGF0dXM9PT00MDEpe2xvY2F0aW9uLmhyZWY9Jy9sb2dpbic7dGhyb3cgbmV3IEVycm9yKCdzZXNzaW9uJyl9cmV0dXJuIHIuanNvbigpLnRoZW4oZnVuY3Rpb24oail7aWYoci5vaylyZXR1cm4gajt0aHJvdyBuZXcgRXJyb3Ioai5lcnJvcnx8KCdlcnJldXIgJytyLnN0YXR1cykpfSl9KX0KZnVuY3Rpb24gcG9zdChwLGIpe3JldHVybiBhcGkocCx7bWV0aG9kOidQT1NUJyxoZWFkZXJzOnsnQ29udGVudC1UeXBlJzonYXBwbGljYXRpb24vanNvbid9LGJvZHk6SlNPTi5zdHJpbmdpZnkoYnx8e30pfSl9CmZ1bmN0aW9uIHRvYXN0KG0pe3ZhciB0PWRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCd0b2FzdCcpO2lmKCF0KXJldHVybjt0LnRleHRDb250ZW50PW07dC5jbGFzc05hbWU9J3RvYXN0IG9uJztjbGVhclRpbWVvdXQodC5faCk7dC5faD1zZXRUaW1lb3V0KGZ1bmN0aW9uKCl7dC5jbGFzc05hbWU9J3RvYXN0J30sMzUwMCl9CmZ1bmN0aW9uIGxvZ291dCgpe3Bvc3QoJy9hcGkvbG9nb3V0JykudGhlbihmdW5jdGlvbigpe2xvY2F0aW9uLmhyZWY9Jy9sb2dpbid9KS5jYXRjaChmdW5jdGlvbigpe2xvY2F0aW9uLmhyZWY9Jy9sb2dpbid9KX0KZnVuY3Rpb24gcGlsbChzKXtyZXR1cm4gJzxzcGFuIGNsYXNzPSJwaWxsJysocy5vbmxpbmU+MD8nIG9uJzonJykrJyI+JytzLm9ubGluZSsnIC8gJytzLnRvdGFsKycgZW4gbGlnbmU8L3NwYW4+J30KZnVuY3Rpb24gYmFyKHRpdGxlKXtyZXR1cm4gJzxoZWFkZXI+PGgxPjxhIGhyZWY9Ii8iPicrZXNjKHRpdGxlfHwnTm9taXRlJykrJzwvYT48L2gxPicrcGlsbChzdCkrJzxzcGFuIGNsYXNzPSJzcCI+PC9zcGFuPjxidXR0b24gb25jbGljaz0ibG9nb3V0KCkiPlF1aXR0ZXI8L2J1dHRvbj48L2hlYWRlcj48ZGl2IGlkPSJ0b2FzdCIgY2xhc3M9InRvYXN0Ij48L2Rpdj4nfQpmdW5jdGlvbiBhY3QoaWQsYSl7cG9zdCgnL2FwaS9ib3RzLycraWQrJy8nK2EpLnRoZW4oZnVuY3Rpb24oKXt0b2FzdCgnRmFpdCcpO3JlZnJlc2goKX0pLmNhdGNoKGZ1bmN0aW9uKGUpe3RvYXN0KGUubWVzc2FnZSl9KX0KZnVuY3Rpb24gZGVsQm90KGlkLG4pe2lmKCFjb25maXJtKCdTdXBwcmltZXIgJytuKycgPyBMZSB0b2tlbiBzZXJhIGVmZmFjZS4nKSlyZXR1cm47YWN0KGlkLCdkZWxldGUnKX0KZnVuY3Rpb24gcmVuYW1lQm90KGlkKXt2YXIgbj1wcm9tcHQoJ05vdXZlYXUgbm9tIGR1IGJvdCcpO2lmKCFuKXJldHVybjtwb3N0KCcvYXBpL2JvdHMvJytpZCsnL3JlbmFtZScse25hbWU6bn0pLnRoZW4oZnVuY3Rpb24oKXt0b2FzdCgnUmVub21tZScpO3JlZnJlc2goKX0pLmNhdGNoKGZ1bmN0aW9uKGUpe3RvYXN0KGUubWVzc2FnZSl9KX0KZnVuY3Rpb24gcm90YXRlVG9rZW4oaWQpe3ZhciB0PXByb21wdCgnTm91dmVhdSB0b2tlbiBEaXNjb3JkIChpbCByZW1wbGFjZSBsIGFuY2llbiknKTtpZighdClyZXR1cm47cG9zdCgnL2FwaS9ib3RzLycraWQrJy90b2tlbicse3Rva2VuOnR9KS50aGVuKGZ1bmN0aW9uKCl7dG9hc3QoJ1Rva2VuIHJlbXBsYWNlLCBib3QgcmVsYW5jZScpO3JlZnJlc2goKX0pLmNhdGNoKGZ1bmN0aW9uKGUpe3RvYXN0KGUubWVzc2FnZSl9KX0KZnVuY3Rpb24gYWRkQm90KGYpe3Bvc3QoJy9hcGkvYm90cycse25hbWU6Zi5uYW1lLnZhbHVlLHRva2VuOmYudG9rZW4udmFsdWV9KS50aGVuKGZ1bmN0aW9uKCl7Zi5yZXNldCgpO3RvYXN0KCdCb3QgYWpvdXRlJyk7cmVmcmVzaCgpfSkuY2F0Y2goZnVuY3Rpb24oZSl7dG9hc3QoZS5tZXNzYWdlKX0pO3JldHVybiBmYWxzZX0KZnVuY3Rpb24gZGVwbG95Tm93KCl7cG9zdCgnL2FwaS91cGRhdGUnKS50aGVuKGZ1bmN0aW9uKGope3RvYXN0KGoubWVzc2FnZXx8J0RlcGxvaWVtZW50IGxhbmNlJyl9KS5jYXRjaChmdW5jdGlvbihlKXt0b2FzdChlLm1lc3NhZ2UpfSl9CmZ1bmN0aW9uIGNvcHlUZXh0KHQpe2lmKG5hdmlnYXRvci5jbGlwYm9hcmQpbmF2aWdhdG9yLmNsaXBib2FyZC53cml0ZVRleHQodCkudGhlbihmdW5jdGlvbigpe3RvYXN0KCdDb3BpZScpfSk7ZWxzZSBwcm9tcHQoJ0NvcGllcicsdCl9CmZ1bmN0aW9uIGNhcmQoYil7CiB2YXIgaD0nPGRpdiBjbGFzcz0iY2FyZCI+PGgzPicrZXNjKGIubmFtZSkrJzwvaDM+PGRpdiBjbGFzcz0ic3ViIj4nK2VzYyhiLnRhZ3x8J2phbWFpcyBjb25uZWN0ZScpKyc8L2Rpdj4nOwogaCs9JzxzcGFuIGNsYXNzPSJiYWRnZSAnKyhiLm9ubGluZT8nb24nOidvZmYnKSsnIj4nKyhiLm9ubGluZT8nZW4gbGlnbmUnOidob3JzIGxpZ25lJykrJzwvc3Bhbj48c3BhbiBjbGFzcz0iYmFkZ2UiPicrYi5ndWlsZHMrJyBzZXJ2ZXVyJysoYi5ndWlsZHM+MT8ncyc6JycpKyc8L3NwYW4+PHNwYW4gY2xhc3M9ImJhZGdlIj4nK2ZtdFVwKGIudXB0aW1lU2VjKSsnPC9zcGFuPic7CiBoKz0nPHNwYW4gY2xhc3M9ImJhZGdlIj4nKyhiLnBsYW49PT0ncHJlbWl1bSc/J3ByZW1pdW0nOidncmF0dWl0JykrJzwvc3Bhbj4nOwogaCs9JzxkaXYgY2xhc3M9InN1YiBtb25vIj4nKyhiLmxpY2VuY2U/ZXNjKGIubGljZW5jZSk6J2xpY2VuY2UgZW4gYXR0ZW50ZScpKyc8L2Rpdj4nOwogaCs9JzxkaXYgY2xhc3M9InN1YiI+JysoYi5ndWlsZExpc3QmJmIuZ3VpbGRMaXN0Lmxlbmd0aD9lc2MoYi5ndWlsZExpc3Quam9pbignLCAnKSk6J2F1Y3VuIHNlcnZldXInKSsnPC9kaXY+JzsKIGgrPSc8ZGl2IGNsYXNzPSJyb3ciPjxhIGNsYXNzPSJidG4iIGhyZWY9Ii9ib3QvJytlc2MoYi5pZCkrJyI+T3V2cmlyPC9hPic7CiBpZihiLm9ubGluZSl7aCs9JzxidXR0b24gb25jbGljaz0iYWN0KFwnJytiLmlkKydcJyxcJ3N0b3BcJykiPkFycmV0ZXI8L2J1dHRvbj48YnV0dG9uIG9uY2xpY2s9ImFjdChcJycrYi5pZCsnXCcsXCdyZXN0YXJ0XCcpIj5SZWRlbWFycmVyPC9idXR0b24+J30KIGVsc2V7aCs9JzxidXR0b24gY2xhc3M9InByaW1hcnkiIG9uY2xpY2s9ImFjdChcJycrYi5pZCsnXCcsXCdzdGFydFwnKSI+RGVtYXJyZXI8L2J1dHRvbj4nfQogaWYoYi5pbnZpdGUpe2grPSc8YSBjbGFzcz0iYnRuIiBocmVmPSInK2VzYyhiLmludml0ZSkrJyIgdGFyZ2V0PSJfYmxhbmsiIHJlbD0ibm9vcGVuZXIiPkludml0ZXI8L2E+J30KIGgrPSc8L2Rpdj48L2Rpdj4nOwogcmV0dXJuIGh9CmZ1bmN0aW9uIHJlbmRlckRhc2goKXsKIHZhciBoPWJhcignTm9taXRlJyk7CiBoKz0nPG1haW4+PGgyPkJvdHM8L2gyPjxkaXYgY2xhc3M9ImdyaWQiIGlkPSJib3RzIj48L2Rpdj4nOwogaCs9JzxoMj5Bam91dGVyIHVuIGJvdDwvaDI+PGRpdiBjbGFzcz0iY2FyZCI+PGZvcm0gY2xhc3M9ImFkZCIgb25zdWJtaXQ9InJldHVybiBhZGRCb3QodGhpcykiPjxpbnB1dCBuYW1lPSJuYW1lIiBwbGFjZWhvbGRlcj0iTm9tIGR1IGJvdCIgcmVxdWlyZWQ+PGlucHV0IG5hbWU9InRva2VuIiBwbGFjZWhvbGRlcj0iVG9rZW4gRGlzY29yZCIgcmVxdWlyZWQgYXV0b2NvbXBsZXRlPSJvZmYiPjxidXR0b24gY2xhc3M9InByaW1hcnkiPkFqb3V0ZXIgZXQgZGVtYXJyZXI8L2J1dHRvbj48L2Zvcm0+PHAgY2xhc3M9InN1YiI+TGUgdG9rZW4gZXN0IGNoaWZmcmUgZW4gYmFzZSAoQUVTLTI1Ni1HQ00pIGV0IG4gZXN0IGphbWFpcyByZW52b3llIGF1IG5hdmlnYXRldXIuPC9wPjwvZGl2Pic7CiBoKz0nPGgyPkpvdXJuYWw8L2gyPjxwcmUgaWQ9ImxvZyI+PC9wcmU+PC9tYWluPic7CiBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnYXBwJykuaW5uZXJIVE1MPWg7CiBmaWxsRGFzaCgpfQpmdW5jdGlvbiBmaWxsRGFzaCgpewogZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2JvdHMnKS5pbm5lckhUTUw9c3QuYm90cy5sZW5ndGg/c3QuYm90cy5tYXAoY2FyZCkuam9pbignJyk6JzxkaXYgY2xhc3M9ImNhcmQiPjxkaXYgY2xhc3M9InN1YiI+QXVjdW4gYm90IHBvdXIgbGUgbW9tZW50LiBBam91dGUgbGUgcHJlbWllciBjaS1kZXNzb3VzLjwvZGl2PjwvZGl2Pic7CiBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnbG9nJykudGV4dENvbnRlbnQ9KHN0LmV2ZW50c3x8W10pLm1hcChmdW5jdGlvbihlKXtyZXR1cm4gbmV3IERhdGUoZS5hdCkudG9Mb2NhbGVUaW1lU3RyaW5nKCkrJyAgJytlLnRleHR9KS5qb2luKCdcbicpfHwncmllbiBwb3VyIGxlIG1vbWVudCd9CmZ1bmN0aW9uIHJlZnJlc2goKXtpZihsb2NhdGlvbi5wYXRobmFtZS5pbmRleE9mKCcvYm90LycpPT09MClyZXR1cm4gbG9hZEJvdCgpO2FwaSgnL2FwaS9zdGF0ZScpLnRoZW4oZnVuY3Rpb24ocyl7c3Q9cztmaWxsRGFzaCgpfSkuY2F0Y2goZnVuY3Rpb24oKXt9KX0KZnVuY3Rpb24gbW9kUm93KG0saWQpewogcmV0dXJuICc8ZGl2IGNsYXNzPSJzdyI+PGRpdj48ZGl2PicrZXNjKG0ubGFiZWwpKycgPHNwYW4gY2xhc3M9ImJhZGdlIj4nK20uY291bnQrJyBjb21tYW5kZXM8L3NwYW4+PC9kaXY+PGRpdiBjbGFzcz0ic3ViIj4nK2VzYyhtLmRlc2MpKyc8L2Rpdj48L2Rpdj4nCiArJzxkaXYgY2xhc3M9InRvZycrKG0uZW5hYmxlZD8nIG9uJzonJykrJyIgb25jbGljaz0ic2V0TW9kKFwnJytpZCsnXCcsXCcnK20ubmFtZSsnXCcsJysobS5lbmFibGVkPydmYWxzZSc6J3RydWUnKSsnKSI+PGI+PC9iPjwvZGl2PjwvZGl2Pid9CmZ1bmN0aW9uIHNldE1vZChpZCxuYW1lLG9uKXtwb3N0KCcvYXBpL2JvdHMvJytpZCsnL21vZHVsZXMvJytlbmNvZGVVUklDb21wb25lbnQobmFtZSkse2VuYWJsZWQ6b259KS50aGVuKGZ1bmN0aW9uKCl7dG9hc3Qob24/J01vZHVsZSBhY3RpdmUnOidNb2R1bGUgY291cGUnKTtsb2FkQm90KCl9KS5jYXRjaChmdW5jdGlvbihlKXt0b2FzdChlLm1lc3NhZ2UpfSl9CmZ1bmN0aW9uIHNldFBsYW4oaWQscGxhbil7cG9zdCgnL2FwaS9ib3RzLycraWQrJy9wbGFuJyx7cGxhbjpwbGFufSkudGhlbihmdW5jdGlvbigpe3RvYXN0KCdQbGFuIG1pcyBhIGpvdXInKTtsb2FkQm90KCl9KS5jYXRjaChmdW5jdGlvbihlKXt0b2FzdChlLm1lc3NhZ2UpfSl9CmZ1bmN0aW9uIHNhdmVQcmVmaXgoaWQsZ2lkKXt2YXIgdj1wcm9tcHQoJ1ByZWZpeGUgcG91ciBjZSBzZXJ2ZXVyICgzIGNhcmFjdGVyZXMgbWF4KScpO2lmKCF2KXJldHVybjtwb3N0KCcvYXBpL2JvdHMvJytpZCsnL2d1aWxkcy8nK2dpZCsnL3ByZWZpeCcse3ByZWZpeDp2fSkudGhlbihmdW5jdGlvbigpe3RvYXN0KCdQcmVmaXhlIGVucmVnaXN0cmUnKTtsb2FkQm90KCl9KS5jYXRjaChmdW5jdGlvbihlKXt0b2FzdChlLm1lc3NhZ2UpfSl9CmZ1bmN0aW9uIGxvYWRCb3QoKXsKIHZhciBpZD1sb2NhdGlvbi5wYXRobmFtZS5zcGxpdCgnLycpWzJdOwogYXBpKCcvYXBpL2JvdHMvJytpZCkudGhlbihmdW5jdGlvbihkKXsKICB2YXIgYj1kLmJvdDsKICB2YXIgaD0nPGhlYWRlcj48aDE+PGEgaHJlZj0iLyI+Tm9taXRlPC9hPjwvaDE+PHNwYW4gY2xhc3M9InBpbGwnKyhiLm9ubGluZT8nIG9uJzonJykrJyI+JysoYi5vbmxpbmU/J2VuIGxpZ25lJzonaG9ycyBsaWduZScpKyc8L3NwYW4+PHNwYW4gY2xhc3M9InNwIj48L3NwYW4+PGJ1dHRvbiBvbmNsaWNrPSJsb2dvdXQoKSI+UXVpdHRlcjwvYnV0dG9uPjwvaGVhZGVyPjxkaXYgaWQ9InRvYXN0IiBjbGFzcz0idG9hc3QiPjwvZGl2Pic7CiAgaCs9JzxtYWluPjxoMj4nK2VzYyhiLm5hbWUpKyc8L2gyPjxkaXYgY2xhc3M9ImdyaWQiPic7CiAgaCs9JzxkaXYgY2xhc3M9ImNhcmQiPjxoMz5FdGF0PC9oMz48ZGl2IGNsYXNzPSJzdWIiPicrZXNjKGIudGFnfHwnamFtYWlzIGNvbm5lY3RlJykrJzwvZGl2PjxkaXYgY2xhc3M9Imt2Ij48c3Bhbj5JZGVudGlmaWFudDwvc3Bhbj48c3BhbiBjbGFzcz0ibW9ubyI+Jytlc2MoYi5pZCkrJzwvc3Bhbj48c3Bhbj5TZXJ2ZXVyczwvc3Bhbj48c3Bhbj4nK2IuZ3VpbGRzKyc8L3NwYW4+PHNwYW4+RW4gbGlnbmUgZGVwdWlzPC9zcGFuPjxzcGFuPicrZm10VXAoYi51cHRpbWVTZWMpKyc8L3NwYW4+PHNwYW4+VmVyc2lvbjwvc3Bhbj48c3Bhbj4nK2VzYyhiLnZlcnNpb24pKyc8L3NwYW4+PC9kaXY+JzsKICBoKz0nPGRpdiBjbGFzcz0icm93Ij4nOwogIGlmKGIub25saW5lKXtoKz0nPGJ1dHRvbiBvbmNsaWNrPSJhY3QoXCcnK2IuaWQrJ1wnLFwnc3RvcFwnKSI+QXJyZXRlcjwvYnV0dG9uPjxidXR0b24gb25jbGljaz0iYWN0KFwnJytiLmlkKydcJyxcJ3Jlc3RhcnRcJykiPlJlZGVtYXJyZXI8L2J1dHRvbj4nfQogIGVsc2V7aCs9JzxidXR0b24gY2xhc3M9InByaW1hcnkiIG9uY2xpY2s9ImFjdChcJycrYi5pZCsnXCcsXCdzdGFydFwnKSI+RGVtYXJyZXI8L2J1dHRvbj4nfQogIGlmKGIuaW52aXRlKXtoKz0nPGEgY2xhc3M9ImJ0biIgaHJlZj0iJytlc2MoYi5pbnZpdGUpKyciIHRhcmdldD0iX2JsYW5rIiByZWw9Im5vb3BlbmVyIj5JbnZpdGVyIHN1ciB1biBzZXJ2ZXVyPC9hPid9CiAgaCs9JzwvZGl2PjxkaXYgY2xhc3M9InJvdyI+PGJ1dHRvbiBvbmNsaWNrPSJyZW5hbWVCb3QoXCcnK2IuaWQrJ1wnKSI+UmVub21tZXI8L2J1dHRvbj48YnV0dG9uIG9uY2xpY2s9InJvdGF0ZVRva2VuKFwnJytiLmlkKydcJykiPk5vdXZlYXUgdG9rZW48L2J1dHRvbj48YnV0dG9uIGNsYXNzPSJkYW5nZXIiIG9uY2xpY2s9ImRlbEJvdChcJycrYi5pZCsnXCcsXCcnK2VzYyhiLm5hbWUpLnJlcGxhY2UoLycvZywnJykrJ1wnKSI+U3VwcHJpbWVyPC9idXR0b24+PC9kaXY+PC9kaXY+JzsKICBoKz0nPGRpdiBjbGFzcz0iY2FyZCI+PGgzPkxpY2VuY2U8L2gzPjxkaXYgY2xhc3M9Im1vbm8iIHN0eWxlPSJmb250LXNpemU6MTVweDttYXJnaW46NnB4IDAiPicrZXNjKGIubGljZW5jZXx8J2VuIGF0dGVudGUnKSsnPC9kaXY+PGRpdiBjbGFzcz0ic3ViIj5QbGFuIGFjdHVlbCA6ICcrKGIucGxhbj09PSdwcmVtaXVtJz8ncHJlbWl1bSc6J2dyYXR1aXQnKSsnLiBMYSBjbGUgZXN0IGdlbmVyZWUgYSBsYSBjcmVhdGlvbiBkdSBib3QgZXQgYWN0aXZlZSBhdXRvbWF0aXF1ZW1lbnQgcXVhbmQgaWwgcmVqb2ludCB1biBzZXJ2ZXVyLjwvZGl2PjxkaXYgY2xhc3M9InJvdyI+PGJ1dHRvbiBvbmNsaWNrPSJjb3B5VGV4dChcJycrZXNjKGIubGljZW5jZXx8JycpKydcJykiPkNvcGllciBsYSBjbGU8L2J1dHRvbj4nKyhiLnBsYW49PT0ncHJlbWl1bSc/JzxidXR0b24gb25jbGljaz0ic2V0UGxhbihcJycrYi5pZCsnXCcsXCdmcmVlXCcpIj5SZXBhc3NlciBncmF0dWl0PC9idXR0b24+JzonPGJ1dHRvbiBjbGFzcz0icHJpbWFyeSIgb25jbGljaz0ic2V0UGxhbihcJycrYi5pZCsnXCcsXCdwcmVtaXVtXCcpIj5QYXNzZXIgcHJlbWl1bTwvYnV0dG9uPicpKyc8L2Rpdj48L2Rpdj4nOwogIGgrPSc8ZGl2IGNsYXNzPSJjYXJkIj48aDM+UHJlZml4ZTwvaDM+PGRpdiBjbGFzcz0ic3ViIj5QcmVmaXhlIHBhciBkZWZhdXQgOiA8Yj4nK2VzYyhiLnByZWZpeCkrJzwvYj4uIENoYXF1ZSBzZXJ2ZXVyIHBldXQgYXZvaXIgbGUgc2llbiwgY2hvaXNpIGEgbCBhY3RpdmF0aW9uIG91IGF2ZWMgbGEgY29tbWFuZGUgcHJlZml4ZS48L2Rpdj48L2Rpdj4nOwogIGgrPSc8L2Rpdj4nOwogIGgrPSc8aDI+TW9kdWxlczwvaDI+PGRpdiBjbGFzcz0iY2FyZCIgaWQ9Im1vZHMiPicrKGQubW9kdWxlc3x8W10pLm1hcChmdW5jdGlvbihtKXtyZXR1cm4gbW9kUm93KG0sYi5pZCl9KS5qb2luKCcnKSsnPC9kaXY+JzsKICBoKz0nPGgyPlNlcnZldXJzPC9oMj48ZGl2IGNsYXNzPSJjYXJkIj4nOwogIGgrPWQuZ3VpbGRzJiZkLmd1aWxkcy5sZW5ndGg/Jzx0YWJsZT48dHI+PHRoPlNlcnZldXI8L3RoPjx0aD5JZGVudGlmaWFudDwvdGg+PHRoPlByZWZpeGU8L3RoPjx0aD48L3RoPjwvdHI+JytkLmd1aWxkcy5tYXAoZnVuY3Rpb24oZyl7cmV0dXJuICc8dHI+PHRkPicrZXNjKGcubmFtZSkrJzwvdGQ+PHRkIGNsYXNzPSJtb25vIj4nK2VzYyhnLmlkKSsnPC90ZD48dGQgY2xhc3M9Im1vbm8iPicrZXNjKGcucHJlZml4KSsnPC90ZD48dGQ+PGJ1dHRvbiBvbmNsaWNrPSJzYXZlUHJlZml4KFwnJytiLmlkKydcJyxcJycrZy5pZCsnXCcpIj5DaGFuZ2VyPC9idXR0b24+PC90ZD48L3RyPid9KS5qb2luKCcnKSsnPC90YWJsZT4nOic8ZGl2IGNsYXNzPSJzdWIiPkF1Y3VuIHNlcnZldXIgcG91ciBsZSBtb21lbnQuIFV0aWxpc2UgbGUgYm91dG9uIEludml0ZXIuPC9kaXY+JzsKICBoKz0nPC9kaXY+PGgyPkpvdXJuYWw8L2gyPjxwcmUgaWQ9ImxvZyI+Jytlc2MoKGQuZXZlbnRzfHxbXSkubWFwKGZ1bmN0aW9uKGUpe3JldHVybiBuZXcgRGF0ZShlLmF0KS50b0xvY2FsZVRpbWVTdHJpbmcoKSsnICAnK2UudGV4dH0pLmpvaW4oJ1xuJyl8fCdyaWVuIHBvdXIgbGUgbW9tZW50JykrJzwvcHJlPjwvbWFpbj4nOwogIGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdhcHAnKS5pbm5lckhUTUw9aDsKICBzdC5vbmxpbmU9Yi5vbmxpbmU/MTowO3N0LnRvdGFsPTE7CiAgZG9jdW1lbnQudGl0bGU9J05vbWl0ZSAtICcrYi5uYW1lOwogfSkuY2F0Y2goZnVuY3Rpb24oZSl7ZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2FwcCcpLmlubmVySFRNTD1iYXIoJ05vbWl0ZScpKyc8bWFpbj48ZGl2IGNsYXNzPSJjYXJkIj48ZGl2IGNsYXNzPSJzdWIiPicrZXNjKGUubWVzc2FnZSkrJzwvZGl2PjxkaXYgY2xhc3M9InJvdyI+PGEgY2xhc3M9ImJ0biIgaHJlZj0iLyI+UmV0b3VyPC9hPjwvZGl2PjwvZGl2PjwvbWFpbj4nfSl9CmRvY3VtZW50LmFkZEV2ZW50TGlzdGVuZXIoJ0RPTUNvbnRlbnRMb2FkZWQnLGZ1bmN0aW9uKCl7CiBpZihsb2NhdGlvbi5wYXRobmFtZS5pbmRleE9mKCcvYm90LycpPT09MCl7bG9hZEJvdCgpO3RpbWVyPXNldEludGVydmFsKGxvYWRCb3QsNTAwMCk7cmV0dXJufQogcmVuZGVyRGFzaCgpOwogYXBpKCcvYXBpL3N0YXRlJykudGhlbihmdW5jdGlvbihzKXtzdD1zO2ZpbGxEYXNoKCl9KS5jYXRjaChmdW5jdGlvbigpe30pOwogdGltZXI9c2V0SW50ZXJ2YWwoZnVuY3Rpb24oKXthcGkoJy9hcGkvc3RhdGUnKS50aGVuKGZ1bmN0aW9uKHMpe3N0PXM7ZmlsbERhc2goKX0pLmNhdGNoKGZ1bmN0aW9uKCl7fSl9LDUwMDApfSk=', 'base64').toString('utf8');

/** Identifiant d'application deduit du token : permet de fabriquer le lien d'invitation. */
function appIdFromToken(token: string): string | null {
  const first = token.split('.')[0] ?? '';
  try {
    const id = Buffer.from(first, 'base64').toString('utf8');
    return /^[0-9]{15,25}$/.test(id) ? id : null;
  } catch { return null; }
}

function inviteUrl(token: string): string | null {
  const id = appIdFromToken(token);
  if (!id) return null;
  return 'https://discord.com/oauth2/authorize?client_id=' + id + '&scope=bot%20applications.commands&permissions=8';
}

const MODULES = [
  { name: 'Utilite', label: 'Utilitaire', desc: 'aide, ping, infos, serveur, utilisateur, stats' },
  { name: 'Moderation', label: 'Moderation', desc: 'clean, role' },
  { name: 'Administration', label: 'Administration', desc: 'prefixe, annonce' },
  { name: 'Jeux', label: 'Jeux', desc: 'pile ou face, de' },
  { name: 'Owner', label: 'Owner', desc: 'licence et commandes du proprietaire' },
];

const attempts = new Map<string, { n: number; until: number }>();
function blocked(ip: string) {
  const a = attempts.get(ip);
  if (!a) return false;
  if (Date.now() > a.until) { attempts.delete(ip); return false; }
  return a.n >= 8;
}
function noteFail(ip: string) {
  const a = attempts.get(ip) ?? { n: 0, until: 0 };
  attempts.set(ip, { n: a.n + 1, until: Date.now() + 15 * 60 * 1000 });
}

function newLicence(): string {
  const hex = '0123456789ABCDEF';
  let out = 'NT-';
  for (let i = 0; i < 16; i++) {
    out += hex[Math.floor(Math.random() * 16)];
    if (i === 3 || i === 7 || i === 11) out += '-';
  }
  return out;
}

function cookies(req: IncomingMessage): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of String(req.headers.cookie ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function sign(opts: ServerOptions) {
  return createHmac('sha256', opts.encryptionKey ?? 'nomite-dev').update('dashboard-session').digest('hex');
}
function same(a: string, b: string) {
  const x = Buffer.from(a); const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
function authed(req: IncomingMessage, opts: ServerOptions) {
  if (!opts.adminToken) return true;
  const c = cookies(req)['nt'];
  if (c && same(c, sign(opts))) return true;
  const url = new URL(req.url ?? '/', 'http://x');
  return req.headers['x-admin-token'] === opts.adminToken || url.searchParams.get('key') === opts.adminToken;
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  if (!chunks.length) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>; }
  catch { throw new Error('JSON invalide'); }
}

function send(res: ServerResponse, code: number, body: unknown, type = 'application/json', extra: Record<string, string> = {}) {
  res.writeHead(code, {
    'Content-Type': type,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'X-Frame-Options': 'SAMEORIGIN',
    'Permissions-Policy': 'geolocation=(), microphone=()',
    ...extra,
  });
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
}

const SHELL = (title: string, body: string, script = '') => '<!doctype html><html lang="fr"><head><meta charset="utf-8">'
  + '<meta name="viewport" content="width=device-width,initial-scale=1"><title>' + title + '</title>'
  + '<link rel="stylesheet" href="/app.css"></head><body>' + body
  + (script ? '<script src="/app.js"></script>' : '') + '</body></html>';

const LOGIN = '<div class="login"><div class="card"><h1>Nomite</h1>'
  + '<p class="sub">Choisis un nom de session et colle la cle d administration (ADMIN_TOKEN).</p>'
  + '<form id="f"><input id="k" type="password" placeholder="Cle administrateur" autocomplete="current-password">'
  + '<div class="row"><button class="primary" type="submit">Entrer</button></div><div class="err" id="e"></div></form>'
  + '</div></div>'
  + '<script>document.getElementById("f").onsubmit=function(ev){ev.preventDefault();'
  + 'fetch("/api/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({token:document.getElementById("k").value})})'
  + '.then(function(r){return r.json().then(function(j){if(r.ok){location.href="/"}else{document.getElementById("e").textContent=j.error||"refuse"}})})};</script>';

const DASH = '<header><h1>Nomite</h1><span class="pill" id="pill">...</span><span class="sp"></span>'
  + '<button onclick="deploy()">Deployer la derniere version</button>'
  + '<button onclick="logout()">Quitter</button></header><main>'
  + '<h2>Bots</h2><div class="grid" id="bots"></div>'
  + '<h2>Ajouter un bot</h2><div class="card"><form class="add" onsubmit="return addBot(this)">'
  + '<input name="name" placeholder="Nom du bot" required><input name="token" placeholder="Token Discord" required autocomplete="off">'
  + '<button class="primary">Ajouter et demarrer</button></form>'
  + '<p class="sub">Le token est chiffre en base (AES-256-GCM) et n est jamais renvoye au navigateur.</p></div>'
  + '<h2>Journal</h2><pre id="log"></pre></main>';

export function startServer(opts: ServerOptions) {
  const { bots } = opts;

  const state = async () => {
    const rows = await prisma.bot.findMany({ orderBy: { createdAt: 'asc' } });
    const live = new Map(bots.list().map((b) => [b.id, b]));
    const list = rows.map((b) => {
      const r = live.get(b.id);
      const invite = opts.encryptionKey && b.tokenEncrypted ? inviteUrl(decryptSecret(b.tokenEncrypted, opts.encryptionKey)) : null;
      return {
        id: b.id, name: b.name, mode: b.mode, version: b.version, invite,
        licence: b.licenceKey, plan: b.plan, prefix: b.prefix,
        online: Boolean(r && r.ready),
        tag: r?.tag ?? null,
        guilds: r?.guilds ?? 0,
        guildList: r?.guildList ?? [],
        uptimeSec: r ? Math.round((Date.now() - r.startedAt) / 1000) : 0,
        status: r ? 'online' : b.status,
      };
    });
    let history: Ev[] = events;
    try {
      const rows = await prisma.botEvent.findMany({ orderBy: { id: 'desc' }, take: 100 });
      history = rows.map((r) => ({ at: r.createdAt.getTime(), level: (r.kind as Ev['level']), text: r.message }));
    } catch { /* base indisponible : on garde la memoire */ }
    return { total: list.length, online: list.filter((b) => b.online).length, bots: list, events: history };
  };

  const startBot = async (id: string) => {
    const bot = await prisma.bot.findUnique({ where: { id } });
    if (!bot) throw new Error('bot inconnu');
    if (!bot.tokenEncrypted) throw new Error('aucun token enregistre');
    if (!opts.encryptionKey) throw new Error('cle de chiffrement absente');
    const token = decryptSecret(bot.tokenEncrypted, opts.encryptionKey);
    const info = await bots.start(bot.id, bot.name, token);
    await prisma.bot.update({ where: { id: bot.id }, data: { status: 'online' } });
    log('ok', bot.name + ' connecte (' + info.guilds + ' serveurs)');
    return info;
  };

  return createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    const path = url.pathname;

    if (path === '/health') {
      const s = opts.health();
      return send(res, s.ok ? 200 : 503, s);
    }
    if (path === '/app.css') return send(res, 200, APP_CSS, 'text/css; charset=utf-8');
    if (path === '/app.js') return send(res, 200, APP_JS, 'application/javascript; charset=utf-8');

    if (path === '/login') return send(res, 200, SHELL('Nomite', LOGIN), 'text/html; charset=utf-8');

    if (path === '/api/login' && req.method === 'POST') {
      const ip = String(req.headers['x-forwarded-for'] ?? '').split(',')[0]!.trim() || 'inconnu';
      if (blocked(ip)) return send(res, 429, { error: 'trop de tentatives, reessayez dans 15 minutes' });
      const body = await readJson(req).catch(() => ({}));
      const token = String(body.token ?? '');
      if (opts.adminToken && token !== opts.adminToken) { noteFail(ip); return send(res, 401, { error: 'cle invalide' }); }
      attempts.delete(ip);
      const cookie = 'nt=' + sign(opts) + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800'
        + (req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '');
      log('info', 'connexion au tableau de bord');
      return send(res, 200, { ok: true }, 'application/json', { 'Set-Cookie': cookie });
    }

    if (path === '/api/logout' && req.method === 'POST') {
      return send(res, 200, { ok: true }, 'application/json', { 'Set-Cookie': 'nt=; Path=/; HttpOnly; Max-Age=0' });
    }

    const keyParam = url.searchParams.get('key');
    if (path === '/' && keyParam && opts.adminToken && keyParam === opts.adminToken) {
      const cookie = 'nt=' + sign(opts) + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800'
        + (req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '');
      res.writeHead(302, { Location: '/', 'Set-Cookie': cookie, 'Cache-Control': 'no-store' });
      return res.end();
    }

    if (!authed(req, opts)) {
      if (path === '/' || (req.method === 'GET' && !path.startsWith('/api/'))) {
        res.writeHead(302, { Location: '/login', 'Cache-Control': 'no-store' });
        return res.end();
      }
      return send(res, 401, { error: 'cle administrateur requise' });
    }

    try {
      if ((path === '/' || path.startsWith('/bot/')) && req.method === 'GET') {
        return send(res, 200, SHELL('Nomite', DASH, 'app.js'), 'text/html; charset=utf-8');
      }
      if (path === '/api/state') return send(res, 200, await state());

      const rb = path.match(/^\/api\/bots\/([^/]+)$/);
      if (rb && req.method === 'GET') {
        const id = rb[1]!;
        const row = await prisma.bot.findUnique({ where: { id } });
        if (!row) return send(res, 404, { error: 'bot inconnu' });
        const live = bots.list().find((x) => x.id === id);
        const invite = opts.encryptionKey && row.tokenEncrypted ? inviteUrl(decryptSecret(row.tokenEncrypted, opts.encryptionKey)) : null;
        const cache = new Map(bots.guildsOf(id).map((g) => [g.id, g] as const));
        let cfgs: Array<{ guildId: string; prefix: string; onboarded: boolean }> = [];
        try { cfgs = await prisma.guildConfig.findMany({ where: { botId: id } }); } catch { /* base indisponible */ }
        const guilds = cfgs.map((c) => ({
          id: c.guildId,
          prefix: c.prefix,
          onboarded: c.onboarded,
          name: cache.get(c.guildId)?.name ?? 'serveur ' + c.guildId.slice(0, 6),
          members: cache.get(c.guildId)?.members ?? 0,
        }));
        let off = new Set<string>();
        try { off = new Set((await prisma.botModule.findMany({ where: { botId: id } })).filter((m) => !m.enabled).map((m) => m.name)); } catch { /* base indisponible */ }
        const modules = MODULES.map((m) => ({ ...m, enabled: !off.has(m.name), count: COMMANDS.filter((c) => c.category === m.name).length }));
        let history: Ev[] = events.slice(0, 40);
        try {
          const rows = await prisma.botEvent.findMany({ orderBy: { id: 'desc' }, take: 40 });
          history = rows.map((r) => ({ at: r.createdAt.getTime(), level: (r.kind as Ev['level']), text: r.message }));
        } catch { /* base indisponible */ }
        return send(res, 200, {
          bot: {
            id: row.id, name: row.name, version: row.version, plan: row.plan, licence: row.licenceKey, prefix: row.prefix, invite,
            online: Boolean(live && live.ready), tag: live?.tag ?? null, guilds: live?.guilds ?? 0,
            uptimeSec: live ? Math.round((Date.now() - live.startedAt) / 1000) : 0,
          },
          guilds, modules, events: history,
        });
      }

      const rm = path.match(/^\/api\/bots\/([^/]+)\/modules\/([^/]+)$/);
      if (rm && req.method === 'POST') {
        const body = await readJson(req);
        const enabled = body.enabled === true || body.enabled === 'true';
        const name = decodeURIComponent(rm[2]!);
        await bots.setModule(rm[1]!, name, enabled);
        log('info', 'module ' + name + (enabled ? ' active' : ' coupe'));
        return send(res, 200, { name, enabled });
      }

      const rg = path.match(/^\/api\/bots\/([^/]+)\/guilds\/([^/]+)\/prefix$/);
      if (rg && req.method === 'POST') {
        const body = await readJson(req);
        const prefix = String(body.prefix ?? '').trim().slice(0, 3);
        if (!prefix) return send(res, 400, { error: 'prefixe vide' });
        await prisma.guildConfig.upsert({
          where: { botId_guildId: { botId: rg[1]!, guildId: rg[2]! } },
          update: { prefix },
          create: { botId: rg[1]!, guildId: rg[2]!, prefix },
        });
        bots.clearPrefix(rg[1]!, rg[2]!);
        log('info', 'prefixe du serveur ' + rg[2] + ' change en ' + prefix);
        return send(res, 200, { prefix });
      }

      if (path === '/api/bots' && req.method === 'POST') {
        if (!opts.encryptionKey) return send(res, 400, { error: 'BOT_ENCRYPTION_KEY manquante cote serveur' });
        const body = await readJson(req);
        const name = String(body.name ?? '').trim();
        const token = String(body.token ?? '').trim();
        if (!name || !token) return send(res, 400, { error: 'nom et token obligatoires' });
        const bot = await prisma.bot.create({ data: { name, mode: 'CUSTOM_TOKEN', licenceKey: newLicence(), tokenEncrypted: encryptSecret(token, opts.encryptionKey), status: 'starting' } });
        try {
          await startBot(bot.id);
          return send(res, 201, { id: bot.id, name: bot.name, status: 'online' });
        } catch (err) {
          await prisma.bot.update({ where: { id: bot.id }, data: { status: 'error' } }).catch(() => {});
          log('error', name + ' : connexion refusee (' + String(err).slice(0, 120) + ')');
          return send(res, 400, { id: bot.id, error: 'connexion Discord refusee : ' + String(err) });
        }
      }

      const m = path.match(/^\/api\/bots\/([^/]+)\/(start|stop|restart|delete)$/);
      if (m && req.method === 'POST') {
        const id = m[1]!; const action = m[2]!;
        const bot = await prisma.bot.findUnique({ where: { id } });
        if (!bot) return send(res, 404, { error: 'bot inconnu' });
        if (action === 'delete') {
          await bots.stop(id).catch(() => {});
          await prisma.bot.delete({ where: { id } });
          log('info', bot.name + ' supprime');
          return send(res, 200, { deleted: true });
        }
        if (action === 'stop') {
          const stopped = await bots.stop(id);
          await prisma.bot.update({ where: { id }, data: { status: 'offline' } });
          log('info', bot.name + ' arrete');
          return send(res, 200, { stopped });
        }
        if (action === 'restart') {
          await bots.stop(id).catch(() => {});
          const info = await startBot(id).catch((err) => { log('error', bot.name + ' : ' + String(err)); throw err; });
          return send(res, 200, { tag: info.tag });
        }
        const info = await startBot(id);
        return send(res, 200, { tag: info.tag });
      }

      const rn = path.match(/^\/api\/bots\/([^/]+)\/rename$/);
      if (rn && req.method === 'POST') {
        const body = await readJson(req);
        const name = String(body.name ?? '').trim();
        if (!name) return send(res, 400, { error: 'nom vide' });
        await prisma.bot.update({ where: { id: rn[1]! }, data: { name } });
        log('info', 'bot renomme en ' + name);
        return send(res, 200, { name });
      }

      const rt = path.match(/^\/api\/bots\/([^/]+)\/token$/);
      if (rt && req.method === 'POST') {
        if (!opts.encryptionKey) return send(res, 400, { error: 'cle de chiffrement absente' });
        const body = await readJson(req);
        const token = String(body.token ?? '').trim();
        if (!token) return send(res, 400, { error: 'token vide' });
        const id = rt[1]!;
        await prisma.bot.update({ where: { id }, data: { tokenEncrypted: encryptSecret(token, opts.encryptionKey), status: 'starting' } });
        await bots.stop(id).catch(() => {});
        try {
          await startBot(id);
          log('ok', 'token remplace et bot relance');
          return send(res, 200, { ok: true });
        } catch (err) {
          await prisma.bot.update({ where: { id }, data: { status: 'error' } }).catch(() => {});
          return send(res, 400, { error: 'connexion refusee : ' + String(err) });
        }
      }

      const rp = path.match(/^\/api\/bots\/([^/]+)\/plan$/);
      if (rp && req.method === 'POST') {
        const body = await readJson(req);
        const plan = String(body.plan ?? 'free') === 'premium' ? 'premium' : 'free';
        await prisma.bot.update({ where: { id: rp[1]! }, data: { plan } });
        log('info', 'plan du bot passe en ' + plan);
        return send(res, 200, { plan });
      }

      if (path === '/api/update' && req.method === 'POST') {
        if (!opts.deployHookUrl) return send(res, 400, { error: 'DEPLOY_HOOK_URL non configuree dans Render' });
        const r = await fetch(opts.deployHookUrl, { method: 'POST' });
        log(r.ok ? 'ok' : 'error', 'deploiement demande (' + r.status + ')');
        return send(res, r.ok ? 200 : 502, { message: r.ok ? 'Deploiement lance, le service redemarre dans deux minutes' : 'Render a refuse la demande' });
      }

      return send(res, 404, { error: 'route inconnue' });
    } catch (err) {
      log('error', String(err).slice(0, 200));
      return send(res, 500, { error: String(err) });
    }
  }).listen(opts.port);
}
