import { createHmac, timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { prisma } from '@nomite/database';
import { decryptSecret, encryptSecret } from '@nomite/core';
import type { BotRunner } from './bots';
import { COMMANDS } from './commands';
import { CATEGORY_ALIAS, CATEGORY_OF } from './registry';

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

const APP_CSS = Buffer.from('Kntib3gtc2l6aW5nOmJvcmRlci1ib3h9Ym9keXttYXJnaW46MDtmb250LWZhbWlseTpzeXN0ZW0tdWksLWFwcGxlLXN5c3RlbSxTZWdvZSBVSSxzYW5zLXNlcmlmO2JhY2tncm91bmQ6IzBiMGQxMjtjb2xvcjojZTdlYWYzfWF7Y29sb3I6IzdhYTJmZn1oZWFkZXJ7ZGlzcGxheTpmbGV4O2FsaWduLWl0ZW1zOmNlbnRlcjtnYXA6MTJweDtwYWRkaW5nOjE2cHggMjBweDtib3JkZXItYm90dG9tOjFweCBzb2xpZCAjMWIyMDI5O3Bvc2l0aW9uOnN0aWNreTt0b3A6MDtiYWNrZ3JvdW5kOiMwYjBkMTI7ei1pbmRleDo1fWhlYWRlciBoMXtmb250LXNpemU6MTdweDttYXJnaW46MDtmb250LXdlaWdodDo2NTB9aGVhZGVyIC5zcHtmbGV4OjF9LnBpbGx7Zm9udC1zaXplOjEycHg7cGFkZGluZzo0cHggOXB4O2JvcmRlci1yYWRpdXM6OTk5cHg7Ym9yZGVyOjFweCBzb2xpZCAjMjYzMDNjO2JhY2tncm91bmQ6IzEyMTYxZDtjb2xvcjojOWZiMGMzfS5waWxsLm9ue2JvcmRlci1jb2xvcjojMWY1YzNhO2JhY2tncm91bmQ6IzBmMjQxOTtjb2xvcjojNWZlMDhhfW1haW57cGFkZGluZzoxOHB4IDIwcHggNjBweDttYXgtd2lkdGg6MTEwMHB4O21hcmdpbjowIGF1dG99aDJ7Zm9udC1zaXplOjEzcHg7dGV4dC10cmFuc2Zvcm06dXBwZXJjYXNlO2xldHRlci1zcGFjaW5nOi44cHg7Y29sb3I6IzdjODc5ODttYXJnaW46MjZweCAwIDEwcHh9LmdyaWR7ZGlzcGxheTpncmlkO2dyaWQtdGVtcGxhdGUtY29sdW1uczpyZXBlYXQoYXV0by1maWxsLG1pbm1heCgyODBweCwxZnIpKTtnYXA6MTJweH0uY2FyZHtib3JkZXI6MXB4IHNvbGlkICMxYjIwMjk7YmFja2dyb3VuZDojMTAxNDE5O2JvcmRlci1yYWRpdXM6MTJweDtwYWRkaW5nOjE0cHh9LmNhcmQgaDN7bWFyZ2luOjAgMCA0cHg7Zm9udC1zaXplOjE1cHh9LnN1Yntmb250LXNpemU6MTJweDtjb2xvcjojN2M4Nzk4O3dvcmQtYnJlYWs6YnJlYWstYWxsfS5iYWRnZXtkaXNwbGF5OmlubGluZS1ibG9jaztmb250LXNpemU6MTFweDtwYWRkaW5nOjJweCA3cHg7Ym9yZGVyLXJhZGl1czo2cHg7bWFyZ2luOjhweCA2cHggOHB4IDA7YmFja2dyb3VuZDojMTYxYjIyO2JvcmRlcjoxcHggc29saWQgIzIzMmEzNDtjb2xvcjojOWZiMGMzfS5iYWRnZS5vbntjb2xvcjojNWZlMDhhO2JvcmRlci1jb2xvcjojMWY1YzNhfS5iYWRnZS5vZmZ7Y29sb3I6I2ZmOGI3YTtib3JkZXItY29sb3I6IzVjMjYyMH0ucm93e2Rpc3BsYXk6ZmxleDtnYXA6OHB4O2ZsZXgtd3JhcDp3cmFwO21hcmdpbi10b3A6MTBweH1idXR0b24saW5wdXR7Zm9udDppbmhlcml0O3BhZGRpbmc6OXB4IDExcHg7Ym9yZGVyLXJhZGl1czo4cHg7Ym9yZGVyOjFweCBzb2xpZCAjMjYzMDNjO2JhY2tncm91bmQ6IzE1MWEyMTtjb2xvcjojZTdlYWYzfWJ1dHRvbntjdXJzb3I6cG9pbnRlcn1idXR0b24ucHJpbWFyeXtiYWNrZ3JvdW5kOiMyZjYyZjA7Ym9yZGVyLWNvbG9yOiMyZjYyZjB9YnV0dG9uLmRhbmdlcntjb2xvcjojZmY4YjdhO2JvcmRlci1jb2xvcjojNGEyMjFjfWlucHV0e2ZsZXg6MTttaW4td2lkdGg6MTIwcHh9Zm9ybS5hZGR7ZGlzcGxheTpmbGV4O2dhcDo4cHg7ZmxleC13cmFwOndyYXB9cHJle2ZvbnQtZmFtaWx5OnVpLW1vbm9zcGFjZSxNZW5sbyxtb25vc3BhY2U7Zm9udC1zaXplOjEycHg7bGluZS1oZWlnaHQ6MS41O2JhY2tncm91bmQ6IzBkMTExNztib3JkZXI6MXB4IHNvbGlkICMxYjIwMjk7Ym9yZGVyLXJhZGl1czoxMHB4O3BhZGRpbmc6MTJweDttYXgtaGVpZ2h0OjMyMHB4O292ZXJmbG93OmF1dG87d2hpdGUtc3BhY2U6cHJlLXdyYXB9LmxvZ2lue21pbi1oZWlnaHQ6MTAwdmg7ZGlzcGxheTpmbGV4O2FsaWduLWl0ZW1zOmNlbnRlcjtqdXN0aWZ5LWNvbnRlbnQ6Y2VudGVyO3BhZGRpbmc6MjBweH0ubG9naW4gLmNhcmR7d2lkdGg6MzYwcHh9LmxvZ2luIGgxe2ZvbnQtc2l6ZToxOHB4O21hcmdpbjowIDAgMTRweH0uZXJye2NvbG9yOiNmZjhiN2E7Zm9udC1zaXplOjEzcHg7bWFyZ2luLXRvcDo4cHh9CmEuYnRue2Rpc3BsYXk6aW5saW5lLWJsb2NrO3BhZGRpbmc6OXB4IDExcHg7Ym9yZGVyLXJhZGl1czo4cHg7Ym9yZGVyOjFweCBzb2xpZCAjMjYzMDNjO2JhY2tncm91bmQ6IzE1MWEyMTtjb2xvcjojZTdlYWYzO3RleHQtZGVjb3JhdGlvbjpub25lfQoudG9ne3dpZHRoOjQ0cHg7aGVpZ2h0OjI0cHg7Ym9yZGVyLXJhZGl1czo5OTlweDtib3JkZXI6MXB4IHNvbGlkICMyNjMwM2M7YmFja2dyb3VuZDojMTUxYTIxO3Bvc2l0aW9uOnJlbGF0aXZlO2N1cnNvcjpwb2ludGVyO2ZsZXg6MCAwIGF1dG99Ci50b2cgYntwb3NpdGlvbjphYnNvbHV0ZTt0b3A6MnB4O2xlZnQ6MnB4O3dpZHRoOjE4cHg7aGVpZ2h0OjE4cHg7Ym9yZGVyLXJhZGl1czo1MCU7YmFja2dyb3VuZDojN2M4Nzk4O3RyYW5zaXRpb246YWxsIC4xNXN9Ci50b2cub257Ym9yZGVyLWNvbG9yOiMxZjVjM2E7YmFja2dyb3VuZDojMGYyNDE5fQoudG9nLm9uIGJ7bGVmdDoyMnB4O2JhY2tncm91bmQ6IzVmZTA4YX0KLnN3e2Rpc3BsYXk6ZmxleDthbGlnbi1pdGVtczpjZW50ZXI7anVzdGlmeS1jb250ZW50OnNwYWNlLWJldHdlZW47Z2FwOjEwcHg7cGFkZGluZzoxMHB4IDA7Ym9yZGVyLWJvdHRvbToxcHggc29saWQgIzFiMjAyOX0KLnN3Omxhc3QtY2hpbGR7Ym9yZGVyLWJvdHRvbTowfQp0YWJsZXt3aWR0aDoxMDAlO2JvcmRlci1jb2xsYXBzZTpjb2xsYXBzZTtmb250LXNpemU6MTNweH0KdGgsdGR7dGV4dC1hbGlnbjpsZWZ0O3BhZGRpbmc6OHB4IDZweDtib3JkZXItYm90dG9tOjFweCBzb2xpZCAjMWIyMDI5fQp0aHtjb2xvcjojN2M4Nzk4O2ZvbnQtd2VpZ2h0OjUwMDtmb250LXNpemU6MTFweDt0ZXh0LXRyYW5zZm9ybTp1cHBlcmNhc2U7bGV0dGVyLXNwYWNpbmc6LjZweH0KLmt2e2Rpc3BsYXk6Z3JpZDtncmlkLXRlbXBsYXRlLWNvbHVtbnM6YXV0byAxZnI7Z2FwOjZweCAxNHB4O2ZvbnQtc2l6ZToxM3B4O21hcmdpbi10b3A6MTBweH0KLmt2IHNwYW46Zmlyc3QtY2hpbGR7Y29sb3I6IzdjODc5OH0KLm1vbm97Zm9udC1mYW1pbHk6dWktbW9ub3NwYWNlLE1lbmxvLG1vbm9zcGFjZTtmb250LXNpemU6MTJweH0KaDEgYXtjb2xvcjppbmhlcml0O3RleHQtZGVjb3JhdGlvbjpub25lfQoudG9hc3R7cG9zaXRpb246Zml4ZWQ7bGVmdDo1MCU7Ym90dG9tOjIwcHg7dHJhbnNmb3JtOnRyYW5zbGF0ZVgoLTUwJSk7YmFja2dyb3VuZDojMGYyNDE5O2JvcmRlcjoxcHggc29saWQgIzFmNWMzYTtjb2xvcjojNWZlMDhhO3BhZGRpbmc6MTBweCAxNHB4O2JvcmRlci1yYWRpdXM6MTBweDtmb250LXNpemU6MTNweDtvcGFjaXR5OjA7cG9pbnRlci1ldmVudHM6bm9uZTt0cmFuc2l0aW9uOm9wYWNpdHkgLjJzfQoudG9hc3Qub257b3BhY2l0eToxfQoKbmF2LnRhYnN7ZGlzcGxheTpmbGV4O2dhcDo2cHg7b3ZlcmZsb3c6YXV0bztwYWRkaW5nOjEwcHggMjBweDtib3JkZXItYm90dG9tOjFweCBzb2xpZCAjMWIyMDI5O3Bvc2l0aW9uOnN0aWNreTt0b3A6MDtiYWNrZ3JvdW5kOiMwYjBkMTI7ei1pbmRleDo0fQpuYXYudGFicyBhLnRhYntmb250LXNpemU6MTNweDtwYWRkaW5nOjdweCAxMXB4O2JvcmRlci1yYWRpdXM6OHB4O2NvbG9yOiM5ZmIwYzM7dGV4dC1kZWNvcmF0aW9uOm5vbmU7d2hpdGUtc3BhY2U6bm93cmFwO2JvcmRlcjoxcHggc29saWQgdHJhbnNwYXJlbnR9Cm5hdi50YWJzIGEudGFiLm9ue2JhY2tncm91bmQ6IzEyMTYxZDtib3JkZXItY29sb3I6IzI2MzAzYztjb2xvcjojZTdlYWYzfQo=', 'base64').toString('utf8');
const APP_JS = Buffer.from('dmFyIHN0PXtvbmxpbmU6MCx0b3RhbDowLGJvdHM6W10sZXZlbnRzOltdfSxvdj1udWxsLHRhYj0nYm90cyc7CmZ1bmN0aW9uIGVzYyh0KXtyZXR1cm4gU3RyaW5nKHQ9PW51bGw/Jyc6dCkucmVwbGFjZSgvJi9nLCcmYW1wOycpLnJlcGxhY2UoLzwvZywnJmx0OycpLnJlcGxhY2UoLz4vZywnJmd0OycpLnJlcGxhY2UoLyIvZywnJnF1b3Q7Jyl9CmZ1bmN0aW9uIGZtdFVwKHMpe2lmKCFzfHxzPDApcmV0dXJuICctJzt2YXIgZD1NYXRoLmZsb29yKHMvODY0MDApO3MtPWQqODY0MDA7dmFyIGg9TWF0aC5mbG9vcihzLzM2MDApO3MtPWgqMzYwMDt2YXIgbT1NYXRoLmZsb29yKHMvNjApO2lmKGQ+MClyZXR1cm4gZCsnIGogJytoKycgaCc7aWYoaD4wKXJldHVybiBoKycgaCAnK1N0cmluZyhtKS5wYWRTdGFydCgyLCcwJyk7cmV0dXJuIG0rJyBtaW4nfQpmdW5jdGlvbiBhcGkocCxvcHQpe3JldHVybiBmZXRjaChwLG9wdCkudGhlbihmdW5jdGlvbihyKXtpZihyLnN0YXR1cz09PTQwMSl7bG9jYXRpb24uaHJlZj0nL2xvZ2luJzt0aHJvdyBuZXcgRXJyb3IoJ3Nlc3Npb24gZXhwaXJlZScpfXJldHVybiByLmpzb24oKS50aGVuKGZ1bmN0aW9uKGope2lmKHIub2spcmV0dXJuIGo7dGhyb3cgbmV3IEVycm9yKGouZXJyb3J8fCgnZXJyZXVyICcrci5zdGF0dXMpKX0pfSl9CmZ1bmN0aW9uIHBvc3QocCxiKXtyZXR1cm4gYXBpKHAse21ldGhvZDonUE9TVCcsaGVhZGVyczp7J0NvbnRlbnQtVHlwZSc6J2FwcGxpY2F0aW9uL2pzb24nfSxib2R5OkpTT04uc3RyaW5naWZ5KGJ8fHt9KX0pfQpmdW5jdGlvbiB0b2FzdChtKXt2YXIgdD1kb2N1bWVudC5nZXRFbGVtZW50QnlJZCgndG9hc3QnKTtpZighdClyZXR1cm47dC50ZXh0Q29udGVudD1tO3QuY2xhc3NOYW1lPSd0b2FzdCBvbic7Y2xlYXJUaW1lb3V0KHQuX2gpO3QuX2g9c2V0VGltZW91dChmdW5jdGlvbigpe3QuY2xhc3NOYW1lPSd0b2FzdCd9LDM1MDApfQpmdW5jdGlvbiBsb2dvdXQoKXtwb3N0KCcvYXBpL2xvZ291dCcpLnRoZW4oZnVuY3Rpb24oKXtsb2NhdGlvbi5ocmVmPScvbG9naW4nfSkuY2F0Y2goZnVuY3Rpb24oKXtsb2NhdGlvbi5ocmVmPScvbG9naW4nfSl9CmZ1bmN0aW9uIGFjdChpZCxhKXtwb3N0KCcvYXBpL2JvdHMvJytpZCsnLycrYSkudGhlbihmdW5jdGlvbigpe3RvYXN0KCdGYWl0Jyk7cmVmcmVzaCgpfSkuY2F0Y2goZnVuY3Rpb24oZSl7dG9hc3QoZS5tZXNzYWdlKX0pfQpmdW5jdGlvbiBkZWxCb3QoaWQsbil7aWYoIWNvbmZpcm0oJ1N1cHByaW1lciAnK24rJyA/IExlIHRva2VuIHNlcmEgZWZmYWNlLicpKXJldHVybjthY3QoaWQsJ2RlbGV0ZScpfQpmdW5jdGlvbiByZW5hbWVCb3QoaWQpe3ZhciBuPXByb21wdCgnTm91dmVhdSBub20gZHUgYm90Jyk7aWYoIW4pcmV0dXJuO3Bvc3QoJy9hcGkvYm90cy8nK2lkKycvcmVuYW1lJyx7bmFtZTpufSkudGhlbihmdW5jdGlvbigpe3RvYXN0KCdSZW5vbW1lJyk7cmVmcmVzaCgpfSkuY2F0Y2goZnVuY3Rpb24oZSl7dG9hc3QoZS5tZXNzYWdlKX0pfQpmdW5jdGlvbiByb3RhdGVUb2tlbihpZCl7dmFyIHY9cHJvbXB0KCdOb3V2ZWF1IHRva2VuIERpc2NvcmQgKGlsIHJlbXBsYWNlIGwgYW5jaWVuKScpO2lmKCF2KXJldHVybjtwb3N0KCcvYXBpL2JvdHMvJytpZCsnL3Rva2VuJyx7dG9rZW46dn0pLnRoZW4oZnVuY3Rpb24oKXt0b2FzdCgnVG9rZW4gcmVtcGxhY2UsIGJvdCByZWxhbmNlJyk7cmVmcmVzaCgpfSkuY2F0Y2goZnVuY3Rpb24oZSl7dG9hc3QoZS5tZXNzYWdlKX0pfQpmdW5jdGlvbiBhZGRCb3QoZil7cG9zdCgnL2FwaS9ib3RzJyx7bmFtZTpmLm5hbWUudmFsdWUsdG9rZW46Zi50b2tlbi52YWx1ZX0pLnRoZW4oZnVuY3Rpb24oKXtmLnJlc2V0KCk7dG9hc3QoJ0JvdCBham91dGUnKTtyZWZyZXNoKCl9KS5jYXRjaChmdW5jdGlvbihlKXt0b2FzdChlLm1lc3NhZ2UpfSk7cmV0dXJuIGZhbHNlfQpmdW5jdGlvbiBkZXBsb3lOb3coKXtwb3N0KCcvYXBpL3VwZGF0ZScpLnRoZW4oZnVuY3Rpb24oail7dG9hc3Qoai5tZXNzYWdlfHwnRGVwbG9pZW1lbnQgbGFuY2UnKX0pLmNhdGNoKGZ1bmN0aW9uKGUpe3RvYXN0KGUubWVzc2FnZSl9KX0KZnVuY3Rpb24gY29weVRleHQodCl7aWYobmF2aWdhdG9yLmNsaXBib2FyZCl7bmF2aWdhdG9yLmNsaXBib2FyZC53cml0ZVRleHQodCk7dG9hc3QoJ0NvcGllJyl9ZWxzZSBwcm9tcHQoJ0NvcGllcicsdCl9CmZ1bmN0aW9uIHNldE1vZChpZCxuYW1lLG9uKXtwb3N0KCcvYXBpL2JvdHMvJytpZCsnL21vZHVsZXMvJytlbmNvZGVVUklDb21wb25lbnQobmFtZSkse2VuYWJsZWQ6b259KS50aGVuKGZ1bmN0aW9uKCl7dG9hc3Qob24/J01vZHVsZSBhY3RpdmUnOidNb2R1bGUgY291cGUnKTtsb2FkQm90KCl9KS5jYXRjaChmdW5jdGlvbihlKXt0b2FzdChlLm1lc3NhZ2UpfSl9CmZ1bmN0aW9uIHNldFBsYW4oaWQscGxhbil7cG9zdCgnL2FwaS9ib3RzLycraWQrJy9wbGFuJyx7cGxhbjpwbGFufSkudGhlbihmdW5jdGlvbigpe3RvYXN0KCdQbGFuIG1pcyBhIGpvdXInKTtyZWZyZXNoKCl9KS5jYXRjaChmdW5jdGlvbihlKXt0b2FzdChlLm1lc3NhZ2UpfSl9CmZ1bmN0aW9uIGNhcmQoYil7CiB2YXIgaD0nPGRpdiBjbGFzcz0iY2FyZCI+PGRpdiBjbGFzcz0icm93IiBzdHlsZT0ibWFyZ2luOjAiPjxoMyBzdHlsZT0iZmxleDoxO21hcmdpbjowIj4nK2VzYyhiLm5hbWUpKyc8L2gzPjxzcGFuIGNsYXNzPSJiYWRnZSAnKyhiLm9ubGluZT8nb24nOidvZmYnKSsnIj4nKyhiLm9ubGluZT8nZW4gbGlnbmUnOidob3JzIGxpZ25lJykrJzwvc3Bhbj48L2Rpdj4nOwogaCs9JzxkaXYgY2xhc3M9InN1YiBtb25vIj4nK2VzYyhiLnRhZ3x8J3Rva2VuIG5vbiBjb25uZWN0ZScpKyc8L2Rpdj4nOwogaCs9JzxzcGFuIGNsYXNzPSJiYWRnZSI+JytiLmd1aWxkcysnIHNlcnZldXInKyhiLmd1aWxkcz4xPydzJzonJykrJzwvc3Bhbj48c3BhbiBjbGFzcz0iYmFkZ2UiPnBsYW4gJysoYi5wbGFuPT09J3ByZW1pdW0nPydwcmVtaXVtJzonZ3JhdHVpdCcpKyc8L3NwYW4+PHNwYW4gY2xhc3M9ImJhZGdlIj5wcmVmaXhlICcrZXNjKGIucHJlZml4fHwnIScpKyc8L3NwYW4+PHNwYW4gY2xhc3M9ImJhZGdlIj4nK2ZtdFVwKGIudXB0aW1lU2VjKSsnPC9zcGFuPjxzcGFuIGNsYXNzPSJiYWRnZSI+JysoYi5waW5nTXN8fDApKycgbXM8L3NwYW4+JzsKIGlmKGIuZHVwbGljYXRlKWgrPSc8c3BhbiBjbGFzcz0iYmFkZ2Ugb2ZmIj5kb3VibG9uIGRlIHRva2VuPC9zcGFuPic7CiBoKz0nPGRpdiBjbGFzcz0ic3ViIiBzdHlsZT0ibWFyZ2luLXRvcDo4cHgiPkxpY2VuY2UgPGIgY2xhc3M9Im1vbm8iPicrZXNjKGIubGljZW5jZSkrJzwvYj4gPGJ1dHRvbiBvbmNsaWNrPSJjb3B5VGV4dChcJycrZXNjKGIubGljZW5jZSkrJ1wnKSI+Q29waWVyPC9idXR0b24+PC9kaXY+JzsKIGgrPSc8ZGl2IGNsYXNzPSJyb3ciPjxidXR0b24gb25jbGljaz0ibG9jYXRpb24uaGFzaD1cJyNzZXJ2ZXVyc1wnIj5TZXJ2ZXVyczwvYnV0dG9uPjxidXR0b24gb25jbGljaz0icmVuYW1lQm90KFwnJytiLmlkKydcJykiPlJlbm9tbWVyPC9idXR0b24+PGJ1dHRvbiBvbmNsaWNrPSJyb3RhdGVUb2tlbihcJycrYi5pZCsnXCcpIj5Ub2tlbjwvYnV0dG9uPic7CiBoKz0nPGJ1dHRvbiBvbmNsaWNrPSJzZXRQbGFuKFwnJytiLmlkKydcJyxcJycrKGIucGxhbj09PSdwcmVtaXVtJz8nZnJlZSc6J3ByZW1pdW0nKSsnXCcpIj5QYXNzZXIgZW4gJysoYi5wbGFuPT09J3ByZW1pdW0nPydncmF0dWl0JzoncHJlbWl1bScpKyc8L2J1dHRvbj4nOwogaCs9JzxidXR0b24gY2xhc3M9InByaW1hcnkiIG9uY2xpY2s9ImxvY2F0aW9uLmhyZWY9XCcvYm90LycrYi5pZCsnXCciPk91dnJpcjwvYnV0dG9uPic7CiBoKz0nPGJ1dHRvbiAnKyhiLm9ubGluZT8nJzonZGlzYWJsZWQnKSsnIG9uY2xpY2s9ImFjdChcJycrYi5pZCsnXCcsXCdyZXN0YXJ0XCcpIj5SZWRlbWFycmVyPC9idXR0b24+JzsKIGgrPSc8YnV0dG9uIGNsYXNzPSJkYW5nZXIiIG9uY2xpY2s9ImRlbEJvdChcJycrYi5pZCsnXCcsXCcnK2VzYyhiLm5hbWUpLnJlcGxhY2UoLycvZywnJykrJ1wnKSI+U3VwcHJpbWVyPC9idXR0b24+PC9kaXY+JzsKIGgrPSc8L2Rpdj4nO3JldHVybiBofQpmdW5jdGlvbiB2aWV3Qm90cygpewogdmFyIGg9JzxoMj5Cb3RzPC9oMj48ZGl2IGlkPSJtZXQiIGNsYXNzPSJncmlkIj48L2Rpdj4nOwogaCs9JzxkaXYgY2xhc3M9ImdyaWQiPicrKHN0LmJvdHMubGVuZ3RoP3N0LmJvdHMubWFwKGNhcmQpLmpvaW4oJycpOic8ZGl2IGNsYXNzPSJjYXJkIj48ZGl2IGNsYXNzPSJzdWIiPkF1Y3VuIGJvdC4gQWpvdXRlIGxlIHByZW1pZXIgY2ktZGVzc291cy48L2Rpdj48L2Rpdj4nKSsnPC9kaXY+JzsKIGgrPSc8aDI+QWpvdXRlciB1biBib3Q8L2gyPjxkaXYgY2xhc3M9ImNhcmQiPjxmb3JtIGNsYXNzPSJhZGQiIG9uc3VibWl0PSJyZXR1cm4gYWRkQm90KHRoaXMpIj48aW5wdXQgbmFtZT0ibmFtZSIgcGxhY2Vob2xkZXI9Ik5vbSBkdSBib3QiIHJlcXVpcmVkPjxpbnB1dCBuYW1lPSJ0b2tlbiIgcGxhY2Vob2xkZXI9IlRva2VuIERpc2NvcmQiIHJlcXVpcmVkPjxidXR0b24gY2xhc3M9InByaW1hcnkiIHR5cGU9InN1Ym1pdCI+QWpvdXRlcjwvYnV0dG9uPjwvZm9ybT48cCBjbGFzcz0ic3ViIj5MZSB0b2tlbiBlc3QgY2hpZmZyZSBlbiBiYXNlLCBqYW1haXMgYWZmaWNoZS4gTGUgYm90IGRlbWFycmUgZGVzIGwgYWpvdXQuPC9wPjwvZGl2Pic7CiBzZXRUaW1lb3V0KGxvYWRNZXRyaWNzLDYwKTsKIHJldHVybiBofQpmdW5jdGlvbiBsb2FkTWV0cmljcygpe2FwaSgnL2FwaS9tZXRyaWNzJykudGhlbihmdW5jdGlvbihtKXsKIHZhciBib3g9ZnVuY3Rpb24odCx2LHMpe3JldHVybiAnPGRpdiBjbGFzcz0iY2FyZCI+PGRpdiBjbGFzcz0ic3ViIj4nK3QrJzwvZGl2PjxkaXYgc3R5bGU9ImZvbnQtc2l6ZToyNnB4O2ZvbnQtd2VpZ2h0OjcwMCI+Jyt2Kyc8L2Rpdj48ZGl2IGNsYXNzPSJzdWIiPicrcysnPC9kaXY+PC9kaXY+J307CiB2YXIgbz1ib3goJ0NvbW1hbmRlcyB1dGlsaXNlZXMnLG0udG90YWwsJ2RlcHVpcyBsZSBkZWJ1dCcpK2JveCgnU2VydmV1cnMnLG0uZ3VpbGRzLCdlbiBiYXNlJykrYm94KCdTYW5jdGlvbnMnLG0uc2FuY3Rpb25zLCdlbnJlZ2lzdHJlZXMnKStib3goJ1RpY2tldHMgb3V2ZXJ0cycsbS50aWNrZXRzLCdlbiBjb3VycycpK2JveCgnVGlyYWdlcyBhY3RpZnMnLG0uZ2l2ZWF3YXlzLCdlbiBjb3VycycpK2JveCgnTWVtYnJlcyBjbGFzc2VzJyxtLmxldmVscywnYXZlYyBYUCcpOwogbys9JzxkaXYgY2xhc3M9ImNhcmQiPjxkaXYgY2xhc3M9InN1YiI+Q29tbWFuZGVzIGxlcyBwbHVzIHV0aWxpc2VlczwvZGl2PicrKG0udG9wJiZtLnRvcC5sZW5ndGg/bS50b3AubWFwKGZ1bmN0aW9uKHgpe3JldHVybiAnPGRpdiBjbGFzcz0icm93IiBzdHlsZT0ibWFyZ2luOjJweCAwIj48c3Bhbj4nK2VzYyh4Lm1lc3NhZ2UpKyc8L3NwYW4+PHNwYW4gY2xhc3M9ImJhZGdlIj4nK3guX2NvdW50Lm1lc3NhZ2UrJzwvc3Bhbj48L2Rpdj4nfSkuam9pbignJyk6JzxzcGFuIGNsYXNzPSJzdWIiPlBhcyBlbmNvcmUgZGUgZG9ubmVlcy48L3NwYW4+JykrJzwvZGl2Pic7CiB2YXIgZWw9ZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ21ldCcpO2lmKGVsKWVsLmlubmVySFRNTD1vOwogfSkuY2F0Y2goZnVuY3Rpb24oKXt9KX0KZnVuY3Rpb24gdmlld0d1aWxkcygpewogdmFyIGc9KG92JiZvdi5ndWlsZHMpfHxbXTsKIHZhciBoPSc8aDI+U2VydmV1cnM8L2gyPjxkaXYgY2xhc3M9ImNhcmQiPic7CiBoKz1nLmxlbmd0aD8nPHRhYmxlPjx0cj48dGg+U2VydmV1cjwvdGg+PHRoPkJvdDwvdGg+PHRoPlByZWZpeGU8L3RoPjx0aD5FdGF0PC90aD48dGg+PC90aD48L3RyPicrZy5tYXAoZnVuY3Rpb24oeCl7CiAgcmV0dXJuICc8dHI+PHRkPicrZXNjKHgubmFtZSkrJzxkaXYgY2xhc3M9InN1YiBtb25vIj4nK2VzYyh4LmlkKSsnPC9kaXY+PC90ZD48dGQ+Jytlc2MoeC5ib3ROYW1lKSsnPC90ZD48dGQgY2xhc3M9Im1vbm8iPicrZXNjKHgucHJlZml4KSsnPC90ZD48dGQ+JysoKHgubWlzc2luZyYmeC5taXNzaW5nLmxlbmd0aCk/JzxzcGFuIGNsYXNzPSJiYWRnZSBvZmYiPicrZXNjKHgubWlzc2luZy5qb2luKCcsICcpKSsnPC9zcGFuPic6JzxzcGFuIGNsYXNzPSJiYWRnZSBvbiI+Y29tcGxldDwvc3Bhbj4nKSsnPC90ZD48dGQ+PGJ1dHRvbiBjbGFzcz0icHJpbWFyeSIgb25jbGljaz0ib3BlblNldHVwKFwnJyt4LmJvdElkKydcJyxcJycreC5pZCsnXCcpIj5Db25maWd1cmVyPC9idXR0b24+IDxidXR0b24gb25jbGljaz0ic2hvd1JvbGVzKFwnJyt4LmJvdElkKydcJyxcJycreC5pZCsnXCcpIj5Sb2xlczwvYnV0dG9uPiA8YnV0dG9uIGNsYXNzPSJkYW5nZXIiIG9uY2xpY2s9InF1aXRHdWlsZChcJycreC5ib3RJZCsnXCcsXCcnK3guaWQrJ1wnLFwnJytlc2MoeC5uYW1lKS5yZXBsYWNlKC8nL2csJycpKydcJykiPlF1aXR0ZXI8L2J1dHRvbj48L3RkPjwvdHI+JwogfSkuam9pbignJykrJzwvdGFibGU+JzonPHAgY2xhc3M9InN1YiI+QXVjdW4gc2VydmV1ciBwb3VyIGxlIG1vbWVudC48L3A+JzsKIGgrPSc8L2Rpdj48ZGl2IGlkPSJnaW5mbyI+PC9kaXY+JzsKIHJldHVybiBofQpmdW5jdGlvbiBvcGVuU2V0dXAoYm90SWQsZ2lkKXsKIGFwaSgnL2FwaS9ib3RzLycrYm90SWQrJy9ndWlsZHMvJytnaWQrJy9jaGFubmVscycpLnRoZW4oZnVuY3Rpb24ocil7CiAgdmFyIG9wdHM9ZnVuY3Rpb24oc2VsKXtyZXR1cm4gJzxvcHRpb24gdmFsdWU9IiI+YXVjdW48L29wdGlvbj4nK3IuY2hhbm5lbHMubWFwKGZ1bmN0aW9uKGMpe3JldHVybiAnPG9wdGlvbiB2YWx1ZT0iJytjLmlkKyciJysoc2VsPT09Yy5pZD8nIHNlbGVjdGVkJzonJykrJz4jJytlc2MoYy5uYW1lKSsnPC9vcHRpb24+J30pLmpvaW4oJycpfTsKICB2YXIgZz0ob3YmJm92Lmd1aWxkc3x8W10pLmZpbHRlcihmdW5jdGlvbih4KXtyZXR1cm4geC5pZD09PWdpZH0pWzBdfHx7fTsKICB2YXIgaD0nPGRpdiBjbGFzcz0iY2FyZCI+PGgzPkNvbmZpZ3VyZXIgJytlc2MoZy5uYW1lfHwnbGUgc2VydmV1cicpKyc8L2gzPic7CiAgaCs9JzxkaXYgY2xhc3M9Imt2Ij48c3Bhbj5QcmVmaXhlPC9zcGFuPjxzcGFuPjxpbnB1dCBpZD0iZl9wcmVmaXgiIG1heGxlbmd0aD0iMyIgc3R5bGU9IndpZHRoOjcwcHgiIHZhbHVlPSInK2VzYyhnLnByZWZpeHx8JyEnKSsnIj48L3NwYW4+JzsKICBoKz0nPHNwYW4+U2Fsb24gYWNjdWVpbDwvc3Bhbj48c3Bhbj48c2VsZWN0IGlkPSJmX3dlbGNvbWUiPicrb3B0cyhnLndlbGNvbWVDaGFubmVsSWQpKyc8L3NlbGVjdD48L3NwYW4+JzsKICBoKz0nPHNwYW4+U2Fsb24gbG9nczwvc3Bhbj48c3Bhbj48c2VsZWN0IGlkPSJmX2xvZ3MiPicrb3B0cyhnLmxvZ0NoYW5uZWxJZCkrJzwvc2VsZWN0Pjwvc3Bhbj48L2Rpdj4nOwogIGgrPSc8ZGl2IGNsYXNzPSJyb3ciPjxidXR0b24gY2xhc3M9InByaW1hcnkiIG9uY2xpY2s9InNhdmVTZXR1cChcJycrYm90SWQrJ1wnLFwnJytnaWQrJ1wnKSI+RW5yZWdpc3RyZXI8L2J1dHRvbj48L2Rpdj48L2Rpdj4nOwogIHZhciBkPWRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdnaW5mbycpO2lmKGQpZC5pbm5lckhUTUw9aDsKICB2YXIgYm94PWRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdnaW5mbycpOwogIGlmKGJveCl7CiAgICB2YXIgZXh0cmE9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnZGl2Jyk7ZXh0cmEuY2xhc3NOYW1lPSdjYXJkJzsKICAgIGV4dHJhLmlubmVySFRNTD0nPGgzPkF0dHJpYnVlciB1biByb2xlPC9oMz48ZGl2IGNsYXNzPSJyb3ciPjxpbnB1dCBpZD0icnUiIHBsYWNlaG9sZGVyPSJJRCBkdSBtZW1icmUiPjxzZWxlY3QgaWQ9InJyIj4nK3Iucm9sZXMubWFwKGZ1bmN0aW9uKHgpe3JldHVybiAnPG9wdGlvbiB2YWx1ZT0iJytlc2MoeC5pZCkrJyI+Jytlc2MoeC5uYW1lKSsnPC9vcHRpb24+J30pLmpvaW4oJycpKyc8L3NlbGVjdD48YnV0dG9uIGNsYXNzPSJwcmltYXJ5IiBvbmNsaWNrPSJhc3NpZ25Sb2xlKFwnJytib3RJZCsnXCcsXCcnK2dpZCsnXCcpIj5BdHRyaWJ1ZXI8L2J1dHRvbj48YnV0dG9uIG9uY2xpY2s9ImFzc2lnblJvbGUoXCcnK2JvdElkKydcJyxcJycrZ2lkKydcJywxKSI+UmV0aXJlcjwvYnV0dG9uPjwvZGl2PjxwIGNsYXNzPSJzdWIiPkNvbGxlIGwgaWRlbnRpZmlhbnQgZHUgbWVtYnJlLiBMZSByb2xlIGR1IGJvdCBkb2l0IGV0cmUgYXUtZGVzc3VzIGR1IHJvbGUgYXR0cmlidWUuPC9wPic7CiAgICBib3guYXBwZW5kQ2hpbGQoZXh0cmEpOwogIH0KIH0pLmNhdGNoKGZ1bmN0aW9uKGUpe3RvYXN0KGUubWVzc2FnZSl9KX0KZnVuY3Rpb24gYXNzaWduUm9sZShib3RJZCxnaWQscmVtb3ZlKXsKIHZhciB1PWRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdydScpO3ZhciByPWRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdycicpOwogaWYoIXV8fCF1LnZhbHVlKXt0b2FzdCgnSWRlbnRpZmlhbnQgZHUgbWVtYnJlIG1hbnF1YW50Jyk7cmV0dXJufQogaWYoIXJ8fCFyLnZhbHVlKXt0b2FzdCgnQ2hvaXNpcyB1biByb2xlJyk7cmV0dXJufQogcG9zdCgnL2FwaS9ib3RzLycrYm90SWQrJy9ndWlsZHMvJytnaWQrJy9yb2xlJyx7dXNlcklkOnUudmFsdWUudHJpbSgpLHJvbGVJZDpyLnZhbHVlLGFjdGlvbjpyZW1vdmU/J3JlbW92ZSc6J2FkZCd9KS50aGVuKGZ1bmN0aW9uKGope3RvYXN0KCdSb2xlICcrai5yb2xlKyhyZW1vdmU/JyByZXRpcmUgYSAnOicgYWpvdXRlIGEgJykrai5tZW1iZXIpfSkuY2F0Y2goZnVuY3Rpb24oZSl7dG9hc3QoZS5tZXNzYWdlKX0pfQpmdW5jdGlvbiBzYXZlU2V0dXAoYm90SWQsZ2lkKXsKIHZhciBwPWRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdmX3ByZWZpeCcpLHc9ZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2Zfd2VsY29tZScpLGw9ZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2ZfbG9ncycpOwogcG9zdCgnL2FwaS9ib3RzLycrYm90SWQrJy9ndWlsZHMvJytnaWQrJy9zZXR0aW5ncycse3ByZWZpeDpwP3AudmFsdWU6Jycsd2VsY29tZUNoYW5uZWxJZDp3P3cudmFsdWU6JycsbG9nQ2hhbm5lbElkOmw/bC52YWx1ZTonJyxvbmJvYXJkZWQ6dHJ1ZX0pLnRoZW4oZnVuY3Rpb24oKXt0b2FzdCgnUmVnbGFnZXMgZW5yZWdpc3RyZXMnKTtyZWZyZXNoKCl9KS5jYXRjaChmdW5jdGlvbihlKXt0b2FzdChlLm1lc3NhZ2UpfSl9CmZ1bmN0aW9uIHNob3dSb2xlcyhib3RJZCxnaWQpewogYXBpKCcvYXBpL2JvdHMvJytib3RJZCsnL2d1aWxkcy8nK2dpZCsnL3JvbGVzJykudGhlbihmdW5jdGlvbihyKXsKICB2YXIgaD0nPGRpdiBjbGFzcz0iY2FyZCI+PGgzPlJvbGVzIGR1IHNlcnZldXI8L2gzPjx0YWJsZT48dHI+PHRoPlJvbGU8L3RoPjx0aD5NZW1icmVzPC90aD48L3RyPicrci5yb2xlcy5tYXAoZnVuY3Rpb24oeCl7cmV0dXJuICc8dHI+PHRkPicrZXNjKHgubmFtZSkrJzwvdGQ+PHRkPicreC5tZW1iZXJzKyc8L3RkPjwvdHI+J30pLmpvaW4oJycpKyc8L3RhYmxlPjwvZGl2Pic7CiAgdmFyIGQ9ZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2dpbmZvJyk7aWYoZClkLmlubmVySFRNTD1oOwogfSkuY2F0Y2goZnVuY3Rpb24oZSl7dG9hc3QoZS5tZXNzYWdlKX0pfQpmdW5jdGlvbiBxdWl0R3VpbGQoYm90SWQsZ2lkLG5hbWUpe2lmKCFjb25maXJtKCdGYWlyZSBxdWl0dGVyICcrbmFtZSsnID8nKSlyZXR1cm47cG9zdCgnL2FwaS9ib3RzLycrYm90SWQrJy9ndWlsZHMvJytnaWQrJy9sZWF2ZScse30pLnRoZW4oZnVuY3Rpb24oKXt0b2FzdCgnTGUgYm90IGEgcXVpdHRlIGxlIHNlcnZldXInKTtyZWZyZXNoKCl9KS5jYXRjaChmdW5jdGlvbihlKXt0b2FzdChlLm1lc3NhZ2UpfSl9CmZ1bmN0aW9uIHZpZXdDb21tdW5pdHkoKXsKIHZhciBiPShzdC5ib3RzfHxbXSlbMF07CiBpZighYilyZXR1cm4gJzxoMj5Db21tdW5hdXRlPC9oMj48cCBjbGFzcz0ic3ViIj5BdWN1biBib3QgZW5yZWdpc3RyZS48L3A+JzsKIHZhciBoPSc8aDI+Q29tbXVuYXV0ZTwvaDI+PHAgY2xhc3M9InN1YiI+U2FuY3Rpb25zLCBuaXZlYXV4LCB0aWNrZXRzLCB0aXJhZ2VzIGV0IHRhZ3MgZGUgJytlc2MoYi5uYW1lKSsnLjwvcD48ZGl2IGlkPSJjb20iIGNsYXNzPSJzdWIiPmNoYXJnZW1lbnQuLi48L2Rpdj4nOwogc2V0VGltZW91dChmdW5jdGlvbigpe2FwaSgnL2FwaS9ib3RzLycrYi5pZCsnL2NvbW11bml0eScpLnRoZW4oZnVuY3Rpb24oZCl7CiAgdmFyIGx2bD1mdW5jdGlvbih4KXtyZXR1cm4gTWF0aC5mbG9vcihNYXRoLnNxcnQoeC81MCkpfTsKICB2YXIgbz0nJzsKICBvKz0nPGRpdiBjbGFzcz0iY2FyZCI+PGgzPlNhbmN0aW9ucyByZWNlbnRlcyA8c3BhbiBjbGFzcz0iYmFkZ2UiPicrZC5zYW5jdGlvbnMubGVuZ3RoKyc8L3NwYW4+PC9oMz4nOwogIG8rPWQuc2FuY3Rpb25zLmxlbmd0aD8nPHRhYmxlPjx0cj48dGg+VHlwZTwvdGg+PHRoPk1lbWJyZTwvdGg+PHRoPlJhaXNvbjwvdGg+PHRoPkRhdGU8L3RoPjwvdHI+JytkLnNhbmN0aW9ucy5tYXAoZnVuY3Rpb24ocyl7cmV0dXJuICc8dHI+PHRkPicrZXNjKHMudHlwZSkrJzwvdGQ+PHRkIGNsYXNzPSJtb25vIj4nK2VzYyhzLnRhcmdldElkKSsnPC90ZD48dGQ+Jytlc2Mocy5yZWFzb258fCctJykrJzwvdGQ+PHRkPicrbmV3IERhdGUocy5jcmVhdGVkQXQpLnRvTG9jYWxlRGF0ZVN0cmluZygnZnItRlInKSsnPC90ZD48L3RyPid9KS5qb2luKCcnKSsnPC90YWJsZT4nOic8cCBjbGFzcz0ic3ViIj5BdWN1bmUgc2FuY3Rpb24uPC9wPic7CiAgbys9JzwvZGl2PjxkaXYgY2xhc3M9ImNhcmQiPjxoMz5DbGFzc2VtZW50IDxzcGFuIGNsYXNzPSJiYWRnZSI+JytkLmxldmVscy5sZW5ndGgrJzwvc3Bhbj48L2gzPic7CiAgbys9ZC5sZXZlbHMubGVuZ3RoPyc8dGFibGU+PHRyPjx0aD4jPC90aD48dGg+TWVtYnJlPC90aD48dGg+Tml2ZWF1PC90aD48dGg+WFA8L3RoPjwvdHI+JytkLmxldmVscy5tYXAoZnVuY3Rpb24oeCxpKXtyZXR1cm4gJzx0cj48dGQ+JysoaSsxKSsnPC90ZD48dGQgY2xhc3M9Im1vbm8iPicrZXNjKHgudXNlcklkKSsnPC90ZD48dGQ+JytsdmwoeC54cCkrJzwvdGQ+PHRkPicreC54cCsnPC90ZD48L3RyPid9KS5qb2luKCcnKSsnPC90YWJsZT4nOic8cCBjbGFzcz0ic3ViIj5QYXMgZW5jb3JlIGQgYWN0aXZpdGUuPC9wPic7CiAgbys9JzwvZGl2PjxkaXYgY2xhc3M9ImNhcmQiPjxoMz5UaWNrZXRzIDxzcGFuIGNsYXNzPSJiYWRnZSI+JytkLnRpY2tldHMubGVuZ3RoKyc8L3NwYW4+PC9oMz4nOwogIG8rPWQudGlja2V0cy5sZW5ndGg/Jzx0YWJsZT48dHI+PHRoPlN1amV0PC90aD48dGg+QXV0ZXVyPC90aD48dGg+RXRhdDwvdGg+PHRoPkRhdGU8L3RoPjwvdHI+JytkLnRpY2tldHMubWFwKGZ1bmN0aW9uKHgpe3JldHVybiAnPHRyPjx0ZD4nK2VzYyh4LnN1YmplY3R8fCctJykrJzwvdGQ+PHRkIGNsYXNzPSJtb25vIj4nK2VzYyh4LnVzZXJJZCkrJzwvdGQ+PHRkPicrZXNjKHguc3RhdHVzKSsnPC90ZD48dGQ+JytuZXcgRGF0ZSh4LmNyZWF0ZWRBdCkudG9Mb2NhbGVEYXRlU3RyaW5nKCdmci1GUicpKyc8L3RkPjwvdHI+J30pLmpvaW4oJycpKyc8L3RhYmxlPic6JzxwIGNsYXNzPSJzdWIiPkF1Y3VuIHRpY2tldC48L3A+JzsKICBvKz0nPC9kaXY+PGRpdiBjbGFzcz0iY2FyZCI+PGgzPlRpcmFnZXMgPHNwYW4gY2xhc3M9ImJhZGdlIj4nK2QuZ2l2ZWF3YXlzLmxlbmd0aCsnPC9zcGFuPjwvaDM+JzsKICBvKz1kLmdpdmVhd2F5cy5sZW5ndGg/Jzx0YWJsZT48dHI+PHRoPlByaXg8L3RoPjx0aD5HYWduYW50czwvdGg+PHRoPkZpbjwvdGg+PC90cj4nK2QuZ2l2ZWF3YXlzLm1hcChmdW5jdGlvbih4KXtyZXR1cm4gJzx0cj48dGQ+Jytlc2MoeC5wcml6ZSkrJzwvdGQ+PHRkPicreC53aW5uZXJzKyc8L3RkPjx0ZD4nKyh4LmVuZGVkPyd0ZXJtaW5lJzpuZXcgRGF0ZSh4LmVuZHNBdCkudG9Mb2NhbGVTdHJpbmcoJ2ZyLUZSJykpKyc8L3RkPjwvdHI+J30pLmpvaW4oJycpKyc8L3RhYmxlPic6JzxwIGNsYXNzPSJzdWIiPkF1Y3VuIHRpcmFnZS48L3A+JzsKICBvKz0nPC9kaXY+PGRpdiBjbGFzcz0iY2FyZCI+PGgzPlRhZ3MgPHNwYW4gY2xhc3M9ImJhZGdlIj4nK2QudGFncy5sZW5ndGgrJzwvc3Bhbj48L2gzPjxwIGNsYXNzPSJzdWIiPicrKGQudGFncy5tYXAoZnVuY3Rpb24oeCl7cmV0dXJuICcjJytlc2MoeC5uYW1lKSsnICgnK3gudXNlcysnKSd9KS5qb2luKCcsICcpfHwnQXVjdW4gdGFnLicpKyc8L3A+PC9kaXY+JzsKICB2YXIgZWw9ZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2NvbScpO2lmKGVsKWVsLmlubmVySFRNTD1vOwogfSkuY2F0Y2goZnVuY3Rpb24oZSl7dmFyIGVsPWRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdjb20nKTtpZihlbCllbC50ZXh0Q29udGVudD1lLm1lc3NhZ2V9KX0sNjApOwogcmV0dXJuIGh9CmZ1bmN0aW9uIHZpZXdMaWNlbmNlcygpewogdmFyIGg9JzxoMj5MaWNlbmNlczwvaDI+PGRpdiBjbGFzcz0iY2FyZCI+PHRhYmxlPjx0cj48dGg+Qm90PC90aD48dGg+Q2xlPC90aD48dGg+UGxhbjwvdGg+PHRoPjwvdGg+PC90cj4nOwogaCs9KHN0LmJvdHN8fFtdKS5tYXAoZnVuY3Rpb24oYil7cmV0dXJuICc8dHI+PHRkPicrZXNjKGIubmFtZSkrJzwvdGQ+PHRkIGNsYXNzPSJtb25vIj4nK2VzYyhiLmxpY2VuY2UpKyc8L3RkPjx0ZD4nK2VzYyhiLnBsYW4pKyc8L3RkPjx0ZD48YnV0dG9uIG9uY2xpY2s9ImNvcHlUZXh0KFwnJytlc2MoYi5saWNlbmNlKSsnXCcpIj5Db3BpZXI8L2J1dHRvbj48L3RkPjwvdHI+J30pLmpvaW4oJycpOwogaCs9JzwvdGFibGU+PHAgY2xhc3M9InN1YiI+Q2hhcXVlIGJvdCByZWNvaXQgdW5lIGNsZSB1bmlxdWUgYSBzYSBjcmVhdGlvbiwgYWN0aXZlZSBhdXRvbWF0aXF1ZW1lbnQgcXVhbmQgaWwgcmVqb2ludCB1biBzZXJ2ZXVyLjwvcD48L2Rpdj4nOwogcmV0dXJuIGh9CmZ1bmN0aW9uIHZpZXdKb3VybmFsKCl7CiB2YXIgZXY9KHN0LmV2ZW50c3x8W10pOwogcmV0dXJuICc8aDI+Sm91cm5hbDwvaDI+PGRpdiBjbGFzcz0iY2FyZCI+PHByZT4nK2VzYyhldi5tYXAoZnVuY3Rpb24oZSl7cmV0dXJuIG5ldyBEYXRlKGUuYXQpLnRvTG9jYWxlU3RyaW5nKCdmci1GUicpKycgIFsnK2UubGV2ZWwrJ10gJytlLnRleHR9KS5qb2luKCdcbicpfHwncmllbiBwb3VyIGxlIG1vbWVudCcpKyc8L3ByZT48L2Rpdj4nfQpmdW5jdGlvbiB2aWV3RGVwbG95KCl7CiB2YXIgaD0nPGgyPkRlcGxvaWVtZW50PC9oMj48ZGl2IGNsYXNzPSJjYXJkIj48cCBjbGFzcz0ic3ViIj5MZSBzZXJ2aWNlIHJlZGVtYXJyZSBkZXB1aXMgbGUgZGVybmllciBjb21taXQgZGUgbGEgYnJhbmNoZSBtYWluLjwvcD48ZGl2IGNsYXNzPSJyb3ciPjxidXR0b24gY2xhc3M9InByaW1hcnkiIG9uY2xpY2s9ImRlcGxveU5vdygpIj5SZWxhbmNlciBsZSBkZXBsb2llbWVudDwvYnV0dG9uPjwvZGl2PjwvZGl2Pic7CiBoKz0nPGRpdiBjbGFzcz0iY2FyZCI+PGgzPkV0YXQ8L2gzPjxzcGFuIGNsYXNzPSJiYWRnZSAnKyhzdC5vbmxpbmU/J29uJzonb2ZmJykrJyI+JytzdC5vbmxpbmUrJyBib3QocykgZW4gbGlnbmU8L3NwYW4+PHNwYW4gY2xhc3M9ImJhZGdlIj4nK3N0LnRvdGFsKycgZW5yZWdpc3RyZShzKTwvc3Bhbj48L2Rpdj4nOwogcmV0dXJuIGh9CmZ1bmN0aW9uIHZpZXdTZXR0aW5ncygpewogdmFyIGg9JzxoMj5SZWdsYWdlczwvaDI+PGRpdiBjbGFzcz0iY2FyZCI+PGgzPlZhcmlhYmxlcyBkIGVudmlyb25uZW1lbnQ8L2gzPjxkaXYgY2xhc3M9InN1YiBtb25vIj5EQVRBQkFTRV9VUkwsIEFETUlOX1RPS0VOLCBCT1RfRU5DUllQVElPTl9LRVksIE1PRFVMRVNfRElSLCBMT0dfTEVWRUwsIERFUExPWV9IT09LX1VSTDwvZGl2PjwvZGl2Pic7CiBoKz0nPGRpdiBjbGFzcz0iY2FyZCI+PGgzPlNlc3Npb248L2gzPjxkaXYgY2xhc3M9InJvdyI+PGJ1dHRvbiBvbmNsaWNrPSJsb2dvdXQoKSI+U2UgZGVjb25uZWN0ZXI8L2J1dHRvbj48L2Rpdj48L2Rpdj4nOwogcmV0dXJuIGh9CmZ1bmN0aW9uIHJlbmRlcigpewogdmFyIHRhYnM9W1snYm90cycsJ0JvdHMnXSxbJ3NlcnZldXJzJywnU2VydmV1cnMnXSxbJ2NvbW11bmF1dGUnLCdDb21tdW5hdXRlJ10sWydsaWNlbmNlcycsJ0xpY2VuY2VzJ10sWydqb3VybmFsJywnSm91cm5hbCddLFsnZGVwbG9pZW1lbnQnLCdEZXBsb2llbWVudCddLFsncmVnbGFnZXMnLCdSZWdsYWdlcyddXTsKIHZhciBoPSc8aGVhZGVyPjxiPk5vbWl0ZTwvYj48c3BhbiBjbGFzcz0ic3ViIj4nK3N0Lm9ubGluZSsnLycrc3QudG90YWwrJyBib3RzIGVuIGxpZ25lPC9zcGFuPjxuYXYgY2xhc3M9InRhYnMiPicrdGFicy5tYXAoZnVuY3Rpb24oeCl7cmV0dXJuICc8YSBjbGFzcz0idGFiJysodGFiPT09eFswXT8nIG9uJzonJykrJyIgaHJlZj0iIycreFswXSsnIj4nK3hbMV0rJzwvYT4nfSkuam9pbignJykrJzwvbmF2PjwvaGVhZGVyPic7CiB2YXIgYm9keT10YWI9PT0nc2VydmV1cnMnP3ZpZXdHdWlsZHMoKTp0YWI9PT0nY29tbXVuYXV0ZSc/dmlld0NvbW11bml0eSgpOnRhYj09PSdsaWNlbmNlcyc/dmlld0xpY2VuY2VzKCk6dGFiPT09J2pvdXJuYWwnP3ZpZXdKb3VybmFsKCk6dGFiPT09J2RlcGxvaWVtZW50Jz92aWV3RGVwbG95KCk6dGFiPT09J3JlZ2xhZ2VzJz92aWV3U2V0dGluZ3MoKTp2aWV3Qm90cygpOwogZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2FwcCcpLmlubmVySFRNTD1oKyc8bWFpbj4nK2JvZHkrJzwvbWFpbj48ZGl2IGlkPSJ0b2FzdCIgY2xhc3M9InRvYXN0Ij48L2Rpdj4nfQpmdW5jdGlvbiByZWZyZXNoKCl7YXBpKCcvYXBpL3N0YXRlJykudGhlbihmdW5jdGlvbihzKXtzdD1zO3JlbmRlcigpfSkuY2F0Y2goZnVuY3Rpb24oZSl7dmFyIGE9ZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2FwcCcpO2lmKGEmJiFzdC5ib3RzLmxlbmd0aClhLmlubmVySFRNTD0nPG1haW4+PGRpdiBjbGFzcz0iY2FyZCI+PGgzPkNvbm5leGlvbiBhdSBzZXJ2aWNlIGltcG9zc2libGU8L2gzPjxkaXYgY2xhc3M9InN1YiI+Jytlc2MoZS5tZXNzYWdlKSsnPC9kaXY+PC9kaXY+PC9tYWluPid9KX0KZnVuY3Rpb24gbG9hZEJvdCgpe3ZhciBpZD1sb2NhdGlvbi5wYXRobmFtZS5zcGxpdCgnLycpWzJdO2FwaSgnL2FwaS9ib3RzLycraWQpLnRoZW4oZnVuY3Rpb24oZCl7CiB2YXIgYj1kLmJvdDsKIHZhciBoPSc8aGVhZGVyPjxiPk5vbWl0ZTwvYj48c3BhbiBjbGFzcz0ic3ViIj4nK2VzYyhiLm5hbWUpKyc8L3NwYW4+PG5hdiBjbGFzcz0idGFicyI+PGEgY2xhc3M9InRhYiIgaHJlZj0iLyI+UmV0b3VyPC9hPjwvbmF2PjwvaGVhZGVyPjxtYWluPic7CiBoKz0nPGRpdiBjbGFzcz0iY2FyZCI+PGgzPicrZXNjKGIubmFtZSkrJyA8c3BhbiBjbGFzcz0iYmFkZ2UgJysoYi5vbmxpbmU/J29uJzonb2ZmJykrJyI+JysoYi5vbmxpbmU/J2VuIGxpZ25lJzonaG9ycyBsaWduZScpKyc8L3NwYW4+PC9oMz48ZGl2IGNsYXNzPSJzdWIgbW9ubyI+Jytlc2MoYi50YWd8fCcnKSsnPC9kaXY+PHNwYW4gY2xhc3M9ImJhZGdlIj5wbGFuICcrZXNjKGIucGxhbikrJzwvc3Bhbj48c3BhbiBjbGFzcz0iYmFkZ2UiPicrYi5waW5nTXMrJyBtczwvc3Bhbj48c3BhbiBjbGFzcz0iYmFkZ2UiPicrYi5ndWlsZHMrJyBzZXJ2ZXVyczwvc3Bhbj48L2Rpdj4nOwogaCs9JzxoMj5Nb2R1bGVzPC9oMj48ZGl2IGNsYXNzPSJjYXJkIj4nKyhkLm1vZHVsZXN8fFtdKS5tYXAoZnVuY3Rpb24obSl7cmV0dXJuICc8ZGl2IGNsYXNzPSJzdyI+PGRpdj48ZGl2PicrZXNjKG0ubGFiZWwpKycgPHNwYW4gY2xhc3M9ImJhZGdlIj4nK20uY291bnQrJyBjb21tYW5kZXM8L3NwYW4+PC9kaXY+PGRpdiBjbGFzcz0ic3ViIj4nK2VzYyhtLmRlc2MpKyc8L2Rpdj48L2Rpdj48ZGl2IGNsYXNzPSJ0b2cnKyhtLmVuYWJsZWQ/JyBvbic6JycpKyciIG9uY2xpY2s9InNldE1vZChcJycrYi5pZCsnXCcsXCcnK2VuY29kZVVSSUNvbXBvbmVudChtLm5hbWUpKydcJywnKyhtLmVuYWJsZWQ/J2ZhbHNlJzondHJ1ZScpKycpIj48L2Rpdj48L2Rpdj4nfSkuam9pbignJykrJzwvZGl2Pic7CiBoKz0nPGgyPlNlcnZldXJzPC9oMj48ZGl2IGNsYXNzPSJjYXJkIj4nKyhkLmd1aWxkcyYmZC5ndWlsZHMubGVuZ3RoP2QuZ3VpbGRzLm1hcChmdW5jdGlvbihnKXtyZXR1cm4gJzxkaXYgY2xhc3M9InJvdyI+PHNwYW4+Jytlc2MoZy5uYW1lKSsnIDxzcGFuIGNsYXNzPSJzdWIgbW9ubyI+Jytlc2MoZy5pZCkrJzwvc3Bhbj48L3NwYW4+PHNwYW4gY2xhc3M9ImJhZGdlIj5wcmVmaXhlICcrZXNjKGcucHJlZml4KSsnPC9zcGFuPjwvZGl2Pid9KS5qb2luKCcnKTonPHAgY2xhc3M9InN1YiI+QXVjdW4gc2VydmV1ci48L3A+JykrJzwvZGl2Pic7CiBoKz0nPGgyPkpvdXJuYWw8L2gyPjxkaXYgY2xhc3M9ImNhcmQiPjxwcmU+Jytlc2MoKGQuZXZlbnRzfHxbXSkubWFwKGZ1bmN0aW9uKGUpe3JldHVybiBuZXcgRGF0ZShlLmF0KS50b0xvY2FsZVRpbWVTdHJpbmcoJ2ZyLUZSJykrJyAgJytlLnRleHR9KS5qb2luKCdcbicpfHwncmllbiBwb3VyIGxlIG1vbWVudCcpKyc8L3ByZT48L2Rpdj48L21haW4+JzsKIGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdhcHAnKS5pbm5lckhUTUw9aDtkb2N1bWVudC50aXRsZT0nTm9taXRlIC0gJytiLm5hbWU7CiB9KS5jYXRjaChmdW5jdGlvbihlKXtkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnYXBwJykuaW5uZXJIVE1MPSc8bWFpbj48ZGl2IGNsYXNzPSJjYXJkIj48aDM+Qm90IGludHJvdXZhYmxlPC9oMz48ZGl2IGNsYXNzPSJzdWIiPicrZXNjKGUubWVzc2FnZSkrJzwvZGl2PjxhIGNsYXNzPSJ0YWIiIGhyZWY9Ii8iPlJldG91cjwvYT48L2Rpdj48L21haW4+J30pfQpmdW5jdGlvbiByb3V0ZSgpe3RhYj0obG9jYXRpb24uaGFzaHx8JyNib3RzJykuc2xpY2UoMSl8fCdib3RzJztyZW5kZXIoKX0KZG9jdW1lbnQuYWRkRXZlbnRMaXN0ZW5lcignRE9NQ29udGVudExvYWRlZCcsZnVuY3Rpb24oKXsKIGlmKGxvY2F0aW9uLnBhdGhuYW1lLmluZGV4T2YoJy9ib3QvJyk9PT0wKXtsb2FkQm90KCk7c2V0SW50ZXJ2YWwobG9hZEJvdCw4MDAwKTtyZXR1cm59CiByb3V0ZSgpO3dpbmRvdy5hZGRFdmVudExpc3RlbmVyKCdoYXNoY2hhbmdlJyxyb3V0ZSk7CiByZWZyZXNoKCk7CiBzZXRJbnRlcnZhbChmdW5jdGlvbigpe2FwaSgnL2FwaS9zdGF0ZScpLnRoZW4oZnVuY3Rpb24ocyl7c3Q9cztyZW5kZXIoKX0pLmNhdGNoKGZ1bmN0aW9uKCl7fSl9LDgwMDApOwogc2V0SW50ZXJ2YWwoZnVuY3Rpb24oKXthcGkoJy9hcGkvb3ZlcnZpZXcnKS50aGVuKGZ1bmN0aW9uKG8pe292PW87aWYodGFiPT09J3NlcnZldXJzJylyZW5kZXIoKX0pLmNhdGNoKGZ1bmN0aW9uKCl7fSl9LDE1MDAwKQp9KTs=', 'base64').toString('utf8');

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
  { name: 'Moderation', label: 'Moderation', desc: 'sanctions, purges, verrouillages, mode lent' },
  { name: 'Administration', label: 'Administration', desc: 'roles, salons, permissions, prefixe' },
  { name: 'Membres', label: 'Membres', desc: 'profils, avatars, roles des membres' },
  { name: 'Serveur', label: 'Serveur', desc: 'statistiques et details du serveur' },
  { name: 'Accueil', label: 'Bienvenue et departs', desc: 'message d accueil, autorole, journal' },
  { name: 'Automod', label: 'Automod', desc: 'invitations et spam' },
  { name: 'Tickets', label: 'Tickets', desc: 'assistance et formulaires' },
  { name: 'Tirages', label: 'Tirages', desc: 'giveaways' },
  { name: 'Activite', label: 'Activite', desc: 'niveaux et classements' },
  { name: 'Outils', label: 'Outils', desc: 'texte, calculs, conversions' },
  { name: 'Jeux', label: 'Jeux', desc: 'des, blagues, citations' },
  { name: 'Owner', label: 'Proprietaire', desc: 'licence et plan' },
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

const DASH = '<main id="app"></main>';

export function startServer(opts: ServerOptions) {
  const { bots } = opts;

  const state = async () => {
    const rows = await prisma.bot.findMany({ orderBy: { createdAt: 'asc' } });
    const live = new Map(bots.list().map((b) => [b.id, b]));
    const firstOfToken = new Map<string, string>();
    for (const b of rows) {
      if (b.tokenEncrypted && !firstOfToken.has(b.tokenEncrypted)) firstOfToken.set(b.tokenEncrypted, b.id);
    }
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
        pingMs: r?.pingMs ?? 0,
        status: r ? 'online' : b.status,
        duplicate: Boolean(b.tokenEncrypted && firstOfToken.get(b.tokenEncrypted) !== b.id),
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

      if (path === '/api/selfcheck') {
        const [guilds, modules, sanctions, tickets, levels, giveaways] = await Promise.all([
          prisma.guildConfig.findMany().catch(() => []),
          prisma.moduleSettings.findMany().catch(() => []),
          prisma.sanction.count().catch(() => 0),
          prisma.ticket.count().catch(() => 0),
          prisma.level.count().catch(() => 0),
          prisma.giveaway.count().catch(() => 0),
        ]);
        return send(res, 200, {
          commandes: COMMANDS.length,
          categories: Array.from(new Set(COMMANDS.map((c) => CATEGORY_OF[c.name] ?? CATEGORY_ALIAS[c.category] ?? c.category))).sort(),
          botsEnLigne: bots.list().length,
          serveursConfigures: guilds.length,
          serveursSansJournal: guilds.filter((g) => !g.logChannelId).length,
          serveursSansAccueil: guilds.filter((g) => !g.welcomeChannelId).length,
          modulesRegles: modules.length,
          sanctions,
          tickets,
          profilsNiveaux: levels,
          tirages: giveaways,
        });
      }

      if (path === '/api/overview') {
        const rows = await prisma.bot.findMany({ orderBy: { createdAt: 'asc' } });
        let cfgs: Array<{ botId: string; guildId: string; prefix: string; onboarded: boolean; welcomeChannelId: string | null; logChannelId: string | null }> = [];
        try { cfgs = await prisma.guildConfig.findMany(); } catch { /* base indisponible */ }
        const names = new Map(rows.map((r) => [r.id, r.name] as const));
        const liveNames = new Map<string, string>();
        for (const b of bots.list()) for (const g of bots.guildsOf(b.id)) liveNames.set(b.id + ':' + g.id, g.name);
        const guilds = cfgs.map((c) => ({
          botId: c.botId,
          botName: names.get(c.botId) ?? 'inconnu',
          id: c.guildId,
          name: liveNames.get(c.botId + ':' + c.guildId) ?? 'serveur ' + c.guildId.slice(0, 6),
          prefix: c.prefix,
          onboarded: c.onboarded,
          welcomeChannelId: c.welcomeChannelId,
          logChannelId: c.logChannelId,
          missing: [
            ...(c.onboarded ? [] : ['prefixe']),
            ...(c.welcomeChannelId ? [] : ['salon accueil']),
            ...(c.logChannelId ? [] : ['salon logs']),
          ],
        }));
        return send(res, 200, { version: rows[0]?.version ?? '0.1.0', uptimeSec: Math.round(process.uptime()), bots: rows.length, guilds });
      }

      const rr = path.match(/^\/api\/bots\/([^/]+)\/guilds\/([^/]+)\/remind$/);
      if (rr && req.method === 'POST') {
        const out = await bots.remind(rr[1]!, rr[2]!);
        log('ok', 'rappel envoye au proprietaire du serveur ' + rr[2]);
        return send(res, 200, out);
      }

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
        const known = new Set(cfgs.map((c) => c.guildId));
        const guilds = [
          ...cfgs.map((c) => ({
            id: c.guildId,
            prefix: c.prefix,
            onboarded: c.onboarded,
            name: cache.get(c.guildId)?.name ?? 'serveur ' + c.guildId.slice(0, 6),
            members: cache.get(c.guildId)?.members ?? 0,
          })),
          ...bots.guildsOf(id).filter((g) => !known.has(g.id)).map((g) => ({
            id: g.id, prefix: row.prefix, onboarded: false, name: g.name, members: g.members,
          })),
        ];
        let off = new Set<string>();
        try { off = new Set((await prisma.botModule.findMany({ where: { botId: id } })).filter((m) => !m.enabled).map((m) => m.name)); } catch { /* base indisponible */ }
        const modules = MODULES.map((m) => ({ ...m, enabled: !off.has(m.name), count: COMMANDS.filter((c) => (CATEGORY_OF[c.name] ?? CATEGORY_ALIAS[c.category] ?? c.category) === m.name).length }));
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

      const rgr = path.match(/^\/api\/bots\/([^/]+)\/guilds\/([^/]+)\/roles$/);
      if (rgr && req.method === 'GET') {
        try {
          const roles = bots.rolesOf(rgr[1]!, rgr[2]!);
          return send(res, 200, { guild: rgr[2], roles });
        } catch (err) {
          return send(res, 400, { error: String(err instanceof Error ? err.message : err) });
        }
      }

      if (path === '/api/metrics' && req.method === 'GET') {
        const [total, top, sanctions, tickets, giveaways, levels, guilds] = await Promise.all([
          prisma.botEvent.count({ where: { kind: 'cmd' } }).catch(() => 0),
          prisma.botEvent.groupBy({ by: ['message'], where: { kind: 'cmd' }, _count: { message: true }, orderBy: { _count: { message: 'desc' } }, take: 8 }).catch(() => []),
          prisma.sanction.count().catch(() => 0),
          prisma.ticket.count({ where: { status: 'open' } }).catch(() => 0),
          prisma.giveaway.count({ where: { ended: false } }).catch(() => 0),
          prisma.level.count().catch(() => 0),
          prisma.guildConfig.count().catch(() => 0),
        ]);
        return send(res, 200, { total, top, sanctions, tickets, giveaways, levels, guilds });
      }

      const rcm = path.match(/^\/api\/bots\/([^/]+)\/community$/);
      if (rcm && req.method === 'GET') {
        const botId = rcm[1]!;
        const [sanctions, levels, tickets, giveaways, tags] = await Promise.all([
          prisma.sanction.findMany({ where: { botId }, orderBy: { createdAt: 'desc' }, take: 20 }).catch(() => []),
          prisma.level.findMany({ where: { botId }, orderBy: { xp: 'desc' }, take: 10 }).catch(() => []),
          prisma.ticket.findMany({ where: { botId }, orderBy: { createdAt: 'desc' }, take: 20 }).catch(() => []),
          prisma.giveaway.findMany({ where: { botId }, orderBy: { createdAt: 'desc' }, take: 20 }).catch(() => []),
          prisma.tag.findMany({ where: { botId }, orderBy: { uses: 'desc' }, take: 30 }).catch(() => []),
        ]);
        return send(res, 200, { sanctions, levels, tickets, giveaways, tags });
      }

      const rch = path.match(/^\/api\/bots\/([^/]+)\/guilds\/([^/]+)\/channels$/);
      if (rch && req.method === 'GET') {
        try {
          return send(res, 200, { channels: bots.channelsOf(rch[1]!, rch[2]!) });
        } catch (err) {
          return send(res, 400, { error: String(err instanceof Error ? err.message : err) });
        }
      }

      const rst = path.match(/^\/api\/bots\/([^/]+)\/guilds\/([^/]+)\/settings$/);
      if (rst && req.method === 'POST') {
        const body = await readJson(req);
        const data: Record<string, unknown> = {};
        if (typeof body.prefix === 'string' && body.prefix.trim()) data.prefix = body.prefix.trim().slice(0, 3);
        if (typeof body.welcomeChannelId === 'string') data.welcomeChannelId = body.welcomeChannelId || null;
        if (typeof body.logChannelId === 'string') data.logChannelId = body.logChannelId || null;
        if (body.onboarded === true) data.onboarded = true;
        const cfg = await prisma.guildConfig.upsert({
          where: { botId_guildId: { botId: rst[1]!, guildId: rst[2]! } },
          update: data,
          create: { botId: rst[1]!, guildId: rst[2]!, prefix: '!', ...data },
        });
        bots.clearPrefix(rst[1]!, rst[2]!);
        log('ok', 'reglages du serveur ' + rst[2] + ' mis a jour');
        return send(res, 200, { config: cfg });
      }

      const rgl = path.match(/^\/api\/bots\/([^/]+)\/guilds\/([^/]+)\/leave$/);
      if (rgl && req.method === 'POST') {
        try {
          const out = await bots.leaveGuild(rgl[1]!, rgl[2]!);
          log('ok', 'bot retire du serveur ' + out.name);
          return send(res, 200, out);
        } catch (err) {
          return send(res, 400, { error: String(err instanceof Error ? err.message : err) });
        }
      }

      const rrole = path.match(/^\/api\/bots\/([^/]+)\/guilds\/([^/]+)\/role$/);
      if (rrole && req.method === 'POST') {
        const body = await readJson(req);
        const userId = String(body.userId ?? '').replace(/[^0-9]/g, '');
        const roleId = String(body.roleId ?? '').replace(/[^0-9]/g, '');
        const action = body.action === 'remove' ? 'remove' : 'add';
        if (!userId || !roleId) return send(res, 400, { error: 'identifiants du membre et du role obligatoires' });
        try {
          const out = await bots.setRole(rrole[1]!, rrole[2]!, userId, roleId, action);
          log('ok', 'role ' + out.role + ' ' + (action === 'remove' ? 'retire a ' : 'ajoute a ') + out.member);
          return send(res, 200, out);
        } catch (err) {
          return send(res, 400, { error: String(err instanceof Error ? err.message : err) });
        }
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
