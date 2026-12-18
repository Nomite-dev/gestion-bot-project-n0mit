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

const APP_CSS = Buffer.from('Kntib3gtc2l6aW5nOmJvcmRlci1ib3h9Ym9keXttYXJnaW46MDtmb250LWZhbWlseTpzeXN0ZW0tdWksLWFwcGxlLXN5c3RlbSxTZWdvZSBVSSxzYW5zLXNlcmlmO2JhY2tncm91bmQ6IzBiMGQxMjtjb2xvcjojZTdlYWYzfWF7Y29sb3I6IzdhYTJmZn1oZWFkZXJ7ZGlzcGxheTpmbGV4O2FsaWduLWl0ZW1zOmNlbnRlcjtnYXA6MTJweDtwYWRkaW5nOjE2cHggMjBweDtib3JkZXItYm90dG9tOjFweCBzb2xpZCAjMWIyMDI5O3Bvc2l0aW9uOnN0aWNreTt0b3A6MDtiYWNrZ3JvdW5kOiMwYjBkMTI7ei1pbmRleDo1fWhlYWRlciBoMXtmb250LXNpemU6MTdweDttYXJnaW46MDtmb250LXdlaWdodDo2NTB9aGVhZGVyIC5zcHtmbGV4OjF9LnBpbGx7Zm9udC1zaXplOjEycHg7cGFkZGluZzo0cHggOXB4O2JvcmRlci1yYWRpdXM6OTk5cHg7Ym9yZGVyOjFweCBzb2xpZCAjMjYzMDNjO2JhY2tncm91bmQ6IzEyMTYxZDtjb2xvcjojOWZiMGMzfS5waWxsLm9ue2JvcmRlci1jb2xvcjojMWY1YzNhO2JhY2tncm91bmQ6IzBmMjQxOTtjb2xvcjojNWZlMDhhfW1haW57cGFkZGluZzoxOHB4IDIwcHggNjBweDttYXgtd2lkdGg6MTEwMHB4O21hcmdpbjowIGF1dG99aDJ7Zm9udC1zaXplOjEzcHg7dGV4dC10cmFuc2Zvcm06dXBwZXJjYXNlO2xldHRlci1zcGFjaW5nOi44cHg7Y29sb3I6IzdjODc5ODttYXJnaW46MjZweCAwIDEwcHh9LmdyaWR7ZGlzcGxheTpncmlkO2dyaWQtdGVtcGxhdGUtY29sdW1uczpyZXBlYXQoYXV0by1maWxsLG1pbm1heCgyODBweCwxZnIpKTtnYXA6MTJweH0uY2FyZHtib3JkZXI6MXB4IHNvbGlkICMxYjIwMjk7YmFja2dyb3VuZDojMTAxNDE5O2JvcmRlci1yYWRpdXM6MTJweDtwYWRkaW5nOjE0cHh9LmNhcmQgaDN7bWFyZ2luOjAgMCA0cHg7Zm9udC1zaXplOjE1cHh9LnN1Yntmb250LXNpemU6MTJweDtjb2xvcjojN2M4Nzk4O3dvcmQtYnJlYWs6YnJlYWstYWxsfS5iYWRnZXtkaXNwbGF5OmlubGluZS1ibG9jaztmb250LXNpemU6MTFweDtwYWRkaW5nOjJweCA3cHg7Ym9yZGVyLXJhZGl1czo2cHg7bWFyZ2luOjhweCA2cHggOHB4IDA7YmFja2dyb3VuZDojMTYxYjIyO2JvcmRlcjoxcHggc29saWQgIzIzMmEzNDtjb2xvcjojOWZiMGMzfS5iYWRnZS5vbntjb2xvcjojNWZlMDhhO2JvcmRlci1jb2xvcjojMWY1YzNhfS5iYWRnZS5vZmZ7Y29sb3I6I2ZmOGI3YTtib3JkZXItY29sb3I6IzVjMjYyMH0ucm93e2Rpc3BsYXk6ZmxleDtnYXA6OHB4O2ZsZXgtd3JhcDp3cmFwO21hcmdpbi10b3A6MTBweH1idXR0b24saW5wdXR7Zm9udDppbmhlcml0O3BhZGRpbmc6OXB4IDExcHg7Ym9yZGVyLXJhZGl1czo4cHg7Ym9yZGVyOjFweCBzb2xpZCAjMjYzMDNjO2JhY2tncm91bmQ6IzE1MWEyMTtjb2xvcjojZTdlYWYzfWJ1dHRvbntjdXJzb3I6cG9pbnRlcn1idXR0b24ucHJpbWFyeXtiYWNrZ3JvdW5kOiMyZjYyZjA7Ym9yZGVyLWNvbG9yOiMyZjYyZjB9YnV0dG9uLmRhbmdlcntjb2xvcjojZmY4YjdhO2JvcmRlci1jb2xvcjojNGEyMjFjfWlucHV0e2ZsZXg6MTttaW4td2lkdGg6MTIwcHh9Zm9ybS5hZGR7ZGlzcGxheTpmbGV4O2dhcDo4cHg7ZmxleC13cmFwOndyYXB9cHJle2ZvbnQtZmFtaWx5OnVpLW1vbm9zcGFjZSxNZW5sbyxtb25vc3BhY2U7Zm9udC1zaXplOjEycHg7bGluZS1oZWlnaHQ6MS41O2JhY2tncm91bmQ6IzBkMTExNztib3JkZXI6MXB4IHNvbGlkICMxYjIwMjk7Ym9yZGVyLXJhZGl1czoxMHB4O3BhZGRpbmc6MTJweDttYXgtaGVpZ2h0OjMyMHB4O292ZXJmbG93OmF1dG87d2hpdGUtc3BhY2U6cHJlLXdyYXB9LmxvZ2lue21pbi1oZWlnaHQ6MTAwdmg7ZGlzcGxheTpmbGV4O2FsaWduLWl0ZW1zOmNlbnRlcjtqdXN0aWZ5LWNvbnRlbnQ6Y2VudGVyO3BhZGRpbmc6MjBweH0ubG9naW4gLmNhcmR7d2lkdGg6MzYwcHh9LmxvZ2luIGgxe2ZvbnQtc2l6ZToxOHB4O21hcmdpbjowIDAgMTRweH0uZXJye2NvbG9yOiNmZjhiN2E7Zm9udC1zaXplOjEzcHg7bWFyZ2luLXRvcDo4cHh9CmEuYnRue2Rpc3BsYXk6aW5saW5lLWJsb2NrO3BhZGRpbmc6OXB4IDExcHg7Ym9yZGVyLXJhZGl1czo4cHg7Ym9yZGVyOjFweCBzb2xpZCAjMjYzMDNjO2JhY2tncm91bmQ6IzE1MWEyMTtjb2xvcjojZTdlYWYzO3RleHQtZGVjb3JhdGlvbjpub25lfQoudG9ne3dpZHRoOjQ0cHg7aGVpZ2h0OjI0cHg7Ym9yZGVyLXJhZGl1czo5OTlweDtib3JkZXI6MXB4IHNvbGlkICMyNjMwM2M7YmFja2dyb3VuZDojMTUxYTIxO3Bvc2l0aW9uOnJlbGF0aXZlO2N1cnNvcjpwb2ludGVyO2ZsZXg6MCAwIGF1dG99Ci50b2cgYntwb3NpdGlvbjphYnNvbHV0ZTt0b3A6MnB4O2xlZnQ6MnB4O3dpZHRoOjE4cHg7aGVpZ2h0OjE4cHg7Ym9yZGVyLXJhZGl1czo1MCU7YmFja2dyb3VuZDojN2M4Nzk4O3RyYW5zaXRpb246YWxsIC4xNXN9Ci50b2cub257Ym9yZGVyLWNvbG9yOiMxZjVjM2E7YmFja2dyb3VuZDojMGYyNDE5fQoudG9nLm9uIGJ7bGVmdDoyMnB4O2JhY2tncm91bmQ6IzVmZTA4YX0KLnN3e2Rpc3BsYXk6ZmxleDthbGlnbi1pdGVtczpjZW50ZXI7anVzdGlmeS1jb250ZW50OnNwYWNlLWJldHdlZW47Z2FwOjEwcHg7cGFkZGluZzoxMHB4IDA7Ym9yZGVyLWJvdHRvbToxcHggc29saWQgIzFiMjAyOX0KLnN3Omxhc3QtY2hpbGR7Ym9yZGVyLWJvdHRvbTowfQp0YWJsZXt3aWR0aDoxMDAlO2JvcmRlci1jb2xsYXBzZTpjb2xsYXBzZTtmb250LXNpemU6MTNweH0KdGgsdGR7dGV4dC1hbGlnbjpsZWZ0O3BhZGRpbmc6OHB4IDZweDtib3JkZXItYm90dG9tOjFweCBzb2xpZCAjMWIyMDI5fQp0aHtjb2xvcjojN2M4Nzk4O2ZvbnQtd2VpZ2h0OjUwMDtmb250LXNpemU6MTFweDt0ZXh0LXRyYW5zZm9ybTp1cHBlcmNhc2U7bGV0dGVyLXNwYWNpbmc6LjZweH0KLmt2e2Rpc3BsYXk6Z3JpZDtncmlkLXRlbXBsYXRlLWNvbHVtbnM6YXV0byAxZnI7Z2FwOjZweCAxNHB4O2ZvbnQtc2l6ZToxM3B4O21hcmdpbi10b3A6MTBweH0KLmt2IHNwYW46Zmlyc3QtY2hpbGR7Y29sb3I6IzdjODc5OH0KLm1vbm97Zm9udC1mYW1pbHk6dWktbW9ub3NwYWNlLE1lbmxvLG1vbm9zcGFjZTtmb250LXNpemU6MTJweH0KaDEgYXtjb2xvcjppbmhlcml0O3RleHQtZGVjb3JhdGlvbjpub25lfQoudG9hc3R7cG9zaXRpb246Zml4ZWQ7bGVmdDo1MCU7Ym90dG9tOjIwcHg7dHJhbnNmb3JtOnRyYW5zbGF0ZVgoLTUwJSk7YmFja2dyb3VuZDojMGYyNDE5O2JvcmRlcjoxcHggc29saWQgIzFmNWMzYTtjb2xvcjojNWZlMDhhO3BhZGRpbmc6MTBweCAxNHB4O2JvcmRlci1yYWRpdXM6MTBweDtmb250LXNpemU6MTNweDtvcGFjaXR5OjA7cG9pbnRlci1ldmVudHM6bm9uZTt0cmFuc2l0aW9uOm9wYWNpdHkgLjJzfQoudG9hc3Qub257b3BhY2l0eToxfQoKbmF2LnRhYnN7ZGlzcGxheTpmbGV4O2dhcDo2cHg7b3ZlcmZsb3c6YXV0bztwYWRkaW5nOjEwcHggMjBweDtib3JkZXItYm90dG9tOjFweCBzb2xpZCAjMWIyMDI5O3Bvc2l0aW9uOnN0aWNreTt0b3A6MDtiYWNrZ3JvdW5kOiMwYjBkMTI7ei1pbmRleDo0fQpuYXYudGFicyBhLnRhYntmb250LXNpemU6MTNweDtwYWRkaW5nOjdweCAxMXB4O2JvcmRlci1yYWRpdXM6OHB4O2NvbG9yOiM5ZmIwYzM7dGV4dC1kZWNvcmF0aW9uOm5vbmU7d2hpdGUtc3BhY2U6bm93cmFwO2JvcmRlcjoxcHggc29saWQgdHJhbnNwYXJlbnR9Cm5hdi50YWJzIGEudGFiLm9ue2JhY2tncm91bmQ6IzEyMTYxZDtib3JkZXItY29sb3I6IzI2MzAzYztjb2xvcjojZTdlYWYzfQo=', 'base64').toString('utf8');
const APP_JS = Buffer.from('dmFyIHN0PXtvbmxpbmU6MCx0b3RhbDowLGJvdHM6W10sZXZlbnRzOltdfSxvdj1udWxsLHRhYj0nYm90cyc7CmZ1bmN0aW9uIGVzYyh0KXtyZXR1cm4gU3RyaW5nKHQ9PW51bGw/Jyc6dCkucmVwbGFjZSgvJi9nLCcmYW1wOycpLnJlcGxhY2UoLzwvZywnJmx0OycpLnJlcGxhY2UoLz4vZywnJmd0OycpLnJlcGxhY2UoLyIvZywnJnF1b3Q7Jyl9CmZ1bmN0aW9uIGZtdFVwKHMpe2lmKCFzfHxzPDApcmV0dXJuICctJzt2YXIgZD1NYXRoLmZsb29yKHMvODY0MDApO3MtPWQqODY0MDA7dmFyIGg9TWF0aC5mbG9vcihzLzM2MDApO3MtPWgqMzYwMDt2YXIgbT1NYXRoLmZsb29yKHMvNjApO2lmKGQ+MClyZXR1cm4gZCsnIGogJytoKycgaCc7aWYoaD4wKXJldHVybiBoKycgaCAnK1N0cmluZyhtKS5wYWRTdGFydCgyLCcwJyk7cmV0dXJuIG0rJyBtaW4nfQpmdW5jdGlvbiBhcGkocCxvcHQpe3JldHVybiBmZXRjaChwLG9wdCkudGhlbihmdW5jdGlvbihyKXtpZihyLnN0YXR1cz09PTQwMSl7bG9jYXRpb24uaHJlZj0nL2xvZ2luJzt0aHJvdyBuZXcgRXJyb3IoJ3Nlc3Npb24nKX1yZXR1cm4gci5qc29uKCkudGhlbihmdW5jdGlvbihqKXtpZihyLm9rKXJldHVybiBqO3Rocm93IG5ldyBFcnJvcihqLmVycm9yfHwoJ2VycmV1ciAnK3Iuc3RhdHVzKSl9KX0pfQpmdW5jdGlvbiBwb3N0KHAsYil7cmV0dXJuIGFwaShwLHttZXRob2Q6J1BPU1QnLGhlYWRlcnM6eydDb250ZW50LVR5cGUnOidhcHBsaWNhdGlvbi9qc29uJ30sYm9keTpKU09OLnN0cmluZ2lmeShifHx7fSl9KX0KZnVuY3Rpb24gdG9hc3QobSl7dmFyIHQ9ZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ3RvYXN0Jyk7aWYoIXQpcmV0dXJuO3QudGV4dENvbnRlbnQ9bTt0LmNsYXNzTmFtZT0ndG9hc3Qgb24nO2NsZWFyVGltZW91dCh0Ll9oKTt0Ll9oPXNldFRpbWVvdXQoZnVuY3Rpb24oKXt0LmNsYXNzTmFtZT0ndG9hc3QnfSwzNTAwKX0KZnVuY3Rpb24gbG9nb3V0KCl7cG9zdCgnL2FwaS9sb2dvdXQnKS50aGVuKGZ1bmN0aW9uKCl7bG9jYXRpb24uaHJlZj0nL2xvZ2luJ30pLmNhdGNoKGZ1bmN0aW9uKCl7bG9jYXRpb24uaHJlZj0nL2xvZ2luJ30pfQpmdW5jdGlvbiBhY3QoaWQsYSl7cG9zdCgnL2FwaS9ib3RzLycraWQrJy8nK2EpLnRoZW4oZnVuY3Rpb24oKXt0b2FzdCgnRmFpdCcpO3JlZnJlc2goKX0pLmNhdGNoKGZ1bmN0aW9uKGUpe3RvYXN0KGUubWVzc2FnZSl9KX0KZnVuY3Rpb24gZGVsQm90KGlkLG4pe2lmKCFjb25maXJtKCdTdXBwcmltZXIgJytuKycgPyBMZSB0b2tlbiBzZXJhIGVmZmFjZS4nKSlyZXR1cm47YWN0KGlkLCdkZWxldGUnKX0KZnVuY3Rpb24gcmVuYW1lQm90KGlkKXt2YXIgbj1wcm9tcHQoJ05vdXZlYXUgbm9tIGR1IGJvdCcpO2lmKCFuKXJldHVybjtwb3N0KCcvYXBpL2JvdHMvJytpZCsnL3JlbmFtZScse25hbWU6bn0pLnRoZW4oZnVuY3Rpb24oKXt0b2FzdCgnUmVub21tZScpO3JlZnJlc2goKX0pLmNhdGNoKGZ1bmN0aW9uKGUpe3RvYXN0KGUubWVzc2FnZSl9KX0KZnVuY3Rpb24gcm90YXRlVG9rZW4oaWQpe3ZhciB2PXByb21wdCgnTm91dmVhdSB0b2tlbiBEaXNjb3JkIChpbCByZW1wbGFjZSBsIGFuY2llbiknKTtpZighdilyZXR1cm47cG9zdCgnL2FwaS9ib3RzLycraWQrJy90b2tlbicse3Rva2VuOnZ9KS50aGVuKGZ1bmN0aW9uKCl7dG9hc3QoJ1Rva2VuIHJlbXBsYWNlLCBib3QgcmVsYW5jZScpO3JlZnJlc2goKX0pLmNhdGNoKGZ1bmN0aW9uKGUpe3RvYXN0KGUubWVzc2FnZSl9KX0KZnVuY3Rpb24gYWRkQm90KGYpe3Bvc3QoJy9hcGkvYm90cycse25hbWU6Zi5uYW1lLnZhbHVlLHRva2VuOmYudG9rZW4udmFsdWV9KS50aGVuKGZ1bmN0aW9uKCl7Zi5yZXNldCgpO3RvYXN0KCdCb3QgYWpvdXRlJyk7cmVmcmVzaCgpfSkuY2F0Y2goZnVuY3Rpb24oZSl7dG9hc3QoZS5tZXNzYWdlKX0pO3JldHVybiBmYWxzZX0KZnVuY3Rpb24gZGVwbG95Tm93KCl7cG9zdCgnL2FwaS91cGRhdGUnKS50aGVuKGZ1bmN0aW9uKGope3RvYXN0KGoubWVzc2FnZXx8J0RlcGxvaWVtZW50IGxhbmNlJyl9KS5jYXRjaChmdW5jdGlvbihlKXt0b2FzdChlLm1lc3NhZ2UpfSl9CmZ1bmN0aW9uIGNvcHlUZXh0KHQpe2lmKG5hdmlnYXRvci5jbGlwYm9hcmQpe25hdmlnYXRvci5jbGlwYm9hcmQud3JpdGVUZXh0KHQpO3RvYXN0KCdDb3BpZScpfWVsc2UgcHJvbXB0KCdDb3BpZXInLHQpfQpmdW5jdGlvbiBzZXRNb2QoaWQsbmFtZSxvbil7cG9zdCgnL2FwaS9ib3RzLycraWQrJy9tb2R1bGVzLycrZW5jb2RlVVJJQ29tcG9uZW50KG5hbWUpLHtlbmFibGVkOm9ufSkudGhlbihmdW5jdGlvbigpe3RvYXN0KG9uPydNb2R1bGUgYWN0aXZlJzonTW9kdWxlIGNvdXBlJyk7bG9hZEJvdCgpfSkuY2F0Y2goZnVuY3Rpb24oZSl7dG9hc3QoZS5tZXNzYWdlKX0pfQpmdW5jdGlvbiBzZXRQbGFuKGlkLHBsYW4pe3Bvc3QoJy9hcGkvYm90cy8nK2lkKycvcGxhbicse3BsYW46cGxhbn0pLnRoZW4oZnVuY3Rpb24oKXt0b2FzdCgnUGxhbiBtaXMgYSBqb3VyJyk7cmVmcmVzaCgpfSkuY2F0Y2goZnVuY3Rpb24oZSl7dG9hc3QoZS5tZXNzYWdlKX0pfQpmdW5jdGlvbiBzYXZlUHJlZml4KGlkLGdpZCl7dmFyIHY9cHJvbXB0KCdQcmVmaXhlIHBvdXIgY2Ugc2VydmV1ciAoMyBjYXJhY3RlcmVzIG1heCknKTtpZighdilyZXR1cm47cG9zdCgnL2FwaS9ib3RzLycraWQrJy9ndWlsZHMvJytnaWQrJy9wcmVmaXgnLHtwcmVmaXg6dn0pLnRoZW4oZnVuY3Rpb24oKXt0b2FzdCgnUHJlZml4ZSBlbnJlZ2lzdHJlJyk7cmVmcmVzaCgpfSkuY2F0Y2goZnVuY3Rpb24oZSl7dG9hc3QoZS5tZXNzYWdlKX0pfQpmdW5jdGlvbiBzaG93Um9sZXMoaWQsZ2lkKXsKIGFwaSgnL2FwaS9ib3RzLycraWQrJy9ndWlsZHMvJytnaWQrJy9yb2xlcycpLnRoZW4oZnVuY3Rpb24ocil7CiAgdmFyIGg9JzxoMz5Sb2xlcyBkdSBzZXJ2ZXVyPC9oMz48dGFibGU+PHRyPjx0aD5Sb2xlPC90aD48dGg+TWVtYnJlczwvdGg+PC90cj4nK3Iucm9sZXMubWFwKGZ1bmN0aW9uKHgpe3JldHVybiAnPHRyPjx0ZD4nK2VzYyh4Lm5hbWUpKyc8L3RkPjx0ZD4nK3gubWVtYmVycysnPC90ZD48L3RyPid9KS5qb2luKCcnKSsnPC90YWJsZT4nOwogIHZhciBkPWRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdnaW5mbycpO2lmKGQpZC5pbm5lckhUTUw9aDtlbHNlIHRvYXN0KCdwYW5uZWF1IGluZGlzcG9uaWJsZScpOwogfSkuY2F0Y2goZnVuY3Rpb24oZSl7dG9hc3QoZS5tZXNzYWdlKX0pfQpmdW5jdGlvbiBxdWl0R3VpbGQoaWQsZ2lkLG4pe2lmKCFjb25maXJtKCdGYWlyZSBxdWl0dGVyICcrbisnID8gTGUgYm90IG5lIHJldmllbmRyYSBxdWUgc2kgdHUgbGUgcmVpbnZpdGVzLicpKXJldHVybjtwb3N0KCcvYXBpL2JvdHMvJytpZCsnL2d1aWxkcy8nK2dpZCsnL2xlYXZlJyx7fSkudGhlbihmdW5jdGlvbigpe3RvYXN0KCdCb3QgcmV0aXJlIGR1IHNlcnZldXInKTtyZWZyZXNoKCl9KS5jYXRjaChmdW5jdGlvbihlKXt0b2FzdChlLm1lc3NhZ2UpfSl9CmZ1bmN0aW9uIHJlbWluZChpZCxnaWQpe3Bvc3QoJy9hcGkvYm90cy8nK2lkKycvZ3VpbGRzLycrZ2lkKycvcmVtaW5kJykudGhlbihmdW5jdGlvbigpe3RvYXN0KCdNZXNzYWdlIGVudm95ZSBhdSBwcm9wcmlldGFpcmUnKX0pLmNhdGNoKGZ1bmN0aW9uKGUpe3RvYXN0KGUubWVzc2FnZSl9KX0KZnVuY3Rpb24gaGVhZGVyKCl7CiB2YXIgdGFicz1bWydib3RzJywnQm90cyddLFsnc2VydmV1cnMnLCdTZXJ2ZXVycyddLFsnY29tbXVuYXV0ZScsJ0NvbW11bmF1dGUnXSxbJ2xpY2VuY2VzJywnTGljZW5jZXMnXSxbJ2pvdXJuYWwnLCdKb3VybmFsJ10sWydkZXBsb2llbWVudCcsJ0RlcGxvaWVtZW50J10sWydyZWdsYWdlcycsJ1JlZ2xhZ2VzJ11dOwogdmFyIGg9JzxoZWFkZXI+PGgxPjxhIGhyZWY9Ii8iPk5vbWl0ZTwvYT48L2gxPjxzcGFuIGNsYXNzPSJwaWxsJysoc3Qub25saW5lPjA/JyBvbic6JycpKyciPicrc3Qub25saW5lKycgLyAnK3N0LnRvdGFsKycgZW4gbGlnbmU8L3NwYW4+PHNwYW4gY2xhc3M9InNwIj48L3NwYW4+PGJ1dHRvbiBvbmNsaWNrPSJsb2dvdXQoKSI+UXVpdHRlcjwvYnV0dG9uPjwvaGVhZGVyPic7CiBoKz0nPG5hdiBjbGFzcz0idGFicyI+Jyt0YWJzLm1hcChmdW5jdGlvbih4KXtyZXR1cm4gJzxhIGNsYXNzPSJ0YWInKyh0YWI9PT14WzBdPycgb24nOicnKSsnIiBocmVmPSIjJyt4WzBdKyciPicreFsxXSsnPC9hPid9KS5qb2luKCcnKSsnPC9uYXY+PGRpdiBpZD0idG9hc3QiIGNsYXNzPSJ0b2FzdCI+PC9kaXY+JzsKIHJldHVybiBofQpmdW5jdGlvbiBjYXJkKGIpewogdmFyIGg9JzxkaXYgY2xhc3M9ImNhcmQiPjxkaXYgY2xhc3M9InJvdyIgc3R5bGU9Im1hcmdpbjowIj48aDMgc3R5bGU9ImZsZXg6MTttYXJnaW46MCI+Jytlc2MoYi5uYW1lKSsnPC9oMz48c3BhbiBjbGFzcz0iYmFkZ2UgJysoYi5vbmxpbmU/J29uJzonb2ZmJykrJyI+JysoYi5vbmxpbmU/J2VuIGxpZ25lJzonaG9ycyBsaWduZScpKyc8L3NwYW4+PC9kaXY+JzsKIGgrPSc8ZGl2IGNsYXNzPSJzdWIiPicrZXNjKGIudGFnfHwnamFtYWlzIGNvbm5lY3RlJykrJzwvZGl2Pic7CiBoKz0nPHNwYW4gY2xhc3M9ImJhZGdlIj4nK2IuZ3VpbGRzKycgc2VydmV1cicrKGIuZ3VpbGRzPjE/J3MnOicnKSsnPC9zcGFuPjxzcGFuIGNsYXNzPSJiYWRnZSI+cGxhbiAnKyhiLnBsYW49PT0ncHJlbWl1bSc/J3ByZW1pdW0nOidncmF0dWl0JykrJzwvc3Bhbj48c3BhbiBjbGFzcz0iYmFkZ2UiPnByZWZpeGUgJytlc2MoYi5wcmVmaXgpKyc8L3NwYW4+PHNwYW4gY2xhc3M9ImJhZGdlIj4nK2ZtdFVwKGIudXB0aW1lU2VjKSsnPC9zcGFuPic7CiBpZihiLmR1cGxpY2F0ZSl7aCs9JzxzcGFuIGNsYXNzPSJiYWRnZSBvZmYiPmRvdWJsb24gZGUgdG9rZW48L3NwYW4+J30KIGgrPSc8ZGl2IGNsYXNzPSJzdWIgbW9ubyI+Jytlc2MoYi5saWNlbmNlfHwnbGljZW5jZSBlbiBhdHRlbnRlJykrJzwvZGl2Pic7CiBoKz0nPGRpdiBjbGFzcz0ic3ViIj4nKyhiLmd1aWxkTGlzdCYmYi5ndWlsZExpc3QubGVuZ3RoP2VzYyhiLmd1aWxkTGlzdC5qb2luKCcsICcpKTonYXVjdW4gc2VydmV1cicpKyc8L2Rpdj4nOwogaCs9JzxkaXYgY2xhc3M9InJvdyI+PGEgY2xhc3M9ImJ0biIgaHJlZj0iL2JvdC8nK2VzYyhiLmlkKSsnIj5PdXZyaXIgbGEgZmljaGU8L2E+JzsKIGlmKGIub25saW5lKXtoKz0nPGJ1dHRvbiBvbmNsaWNrPSJhY3QoXCcnK2IuaWQrJ1wnLFwnc3RvcFwnKSI+QXJyZXRlcjwvYnV0dG9uPjxidXR0b24gb25jbGljaz0iYWN0KFwnJytiLmlkKydcJyxcJ3Jlc3RhcnRcJykiPlJlZGVtYXJyZXI8L2J1dHRvbj4nfQogZWxzZSBpZighYi5kdXBsaWNhdGUpe2grPSc8YnV0dG9uIGNsYXNzPSJwcmltYXJ5IiBvbmNsaWNrPSJhY3QoXCcnK2IuaWQrJ1wnLFwnc3RhcnRcJykiPkRlbWFycmVyPC9idXR0b24+J30KIGlmKGIuaW52aXRlKXtoKz0nPGEgY2xhc3M9ImJ0biIgaHJlZj0iJytlc2MoYi5pbnZpdGUpKyciIHRhcmdldD0iX2JsYW5rIiByZWw9Im5vb3BlbmVyIj5JbnZpdGVyPC9hPid9CiBoKz0nPC9kaXY+PC9kaXY+JztyZXR1cm4gaH0KZnVuY3Rpb24gdmlld0JvdHMoKXsKIHZhciBoPSc8aDI+Qm90czwvaDI+PGRpdiBjbGFzcz0iZ3JpZCI+Jysoc3QuYm90cy5sZW5ndGg/c3QuYm90cy5tYXAoY2FyZCkuam9pbignJyk6JzxkaXYgY2xhc3M9ImNhcmQiPjxkaXYgY2xhc3M9InN1YiI+QXVjdW4gYm90LiBBam91dGUgbGUgcHJlbWllciBjaS1kZXNzb3VzLjwvZGl2PjwvZGl2PicpKyc8L2Rpdj4nOwogaCs9JzxoMj5Bam91dGVyIHVuIGJvdDwvaDI+PGRpdiBjbGFzcz0iY2FyZCI+PGZvcm0gY2xhc3M9ImFkZCIgb25zdWJtaXQ9InJldHVybiBhZGRCb3QodGhpcykiPjxpbnB1dCBuYW1lPSJuYW1lIiBwbGFjZWhvbGRlcj0iTm9tIGR1IGJvdCIgcmVxdWlyZWQ+PGlucHV0IG5hbWU9InRva2VuIiBwbGFjZWhvbGRlcj0iVG9rZW4gRGlzY29yZCIgcmVxdWlyZWQgYXV0b2NvbXBsZXRlPSJvZmYiPjxidXR0b24gY2xhc3M9InByaW1hcnkiPkFqb3V0ZXIgZXQgZGVtYXJyZXI8L2J1dHRvbj48L2Zvcm0+PHAgY2xhc3M9InN1YiI+TGUgdG9rZW4gZXN0IGNoaWZmcmUgZW4gYmFzZSAoQUVTLTI1Ni1HQ00pIGV0IG4gZXN0IGphbWFpcyByZW52b3llIGF1IG5hdmlnYXRldXIuIFVuIG1lbWUgYm90IERpc2NvcmQgbmUgZG9pdCBldHJlIGFqb3V0ZSBxdSB1bmUgZm9pcy48L3A+PC9kaXY+JzsKIHJldHVybiBofQpmdW5jdGlvbiBvcGVuU2V0dXAoYm90SWQsZ2lkKXsKIGFwaSgnL2FwaS9ib3RzLycrYm90SWQrJy9ndWlsZHMvJytnaWQrJy9jaGFubmVscycpLnRoZW4oZnVuY3Rpb24ocil7CiAgdmFyIG9wdHM9ZnVuY3Rpb24oc2VsKXtyZXR1cm4gJzxvcHRpb24gdmFsdWU9IiI+YXVjdW48L29wdGlvbj4nK3IuY2hhbm5lbHMubWFwKGZ1bmN0aW9uKGMpe3JldHVybiAnPG9wdGlvbiB2YWx1ZT0iJytjLmlkKyciJysoc2VsPT09Yy5pZD8nIHNlbGVjdGVkJzonJykrJz4jJytlc2MoYy5uYW1lKSsnPC9vcHRpb24+J30pLmpvaW4oJycpfTsKICB2YXIgZz0ob3YmJm92Lmd1aWxkc3x8W10pLmZpbHRlcihmdW5jdGlvbih4KXtyZXR1cm4geC5pZD09PWdpZH0pWzBdfHx7fTsKICB2YXIgaD0nPGgzPkNvbmZpZ3VyZXIgJytlc2MoZy5uYW1lfHwnbGUgc2VydmV1cicpKyc8L2gzPic7CiAgaCs9JzxkaXYgY2xhc3M9Imt2Ij48c3Bhbj5QcmVmaXhlPC9zcGFuPjxzcGFuPjxpbnB1dCBpZD0iZl9wcmVmaXgiIG1heGxlbmd0aD0iMyIgc3R5bGU9IndpZHRoOjcwcHgiIHZhbHVlPSInK2VzYyhnLnByZWZpeHx8JyEnKSsnIj48L3NwYW4+JzsKICBoKz0nPHNwYW4+U2Fsb24gYWNjdWVpbDwvc3Bhbj48c3Bhbj48c2VsZWN0IGlkPSJmX3dlbGNvbWUiPicrb3B0cyhnLndlbGNvbWVDaGFubmVsSWQpKyc8L3NlbGVjdD48L3NwYW4+JzsKICBoKz0nPHNwYW4+U2Fsb24gbG9nczwvc3Bhbj48c3Bhbj48c2VsZWN0IGlkPSJmX2xvZ3MiPicrb3B0cyhnLmxvZ0NoYW5uZWxJZCkrJzwvc2VsZWN0Pjwvc3Bhbj48L2Rpdj4nOwogIGgrPSc8ZGl2IGNsYXNzPSJyb3ciPjxidXR0b24gY2xhc3M9InByaW1hcnkiIG9uY2xpY2s9InNhdmVTZXR1cChcJycrYm90SWQrJ1wnLFwnJytnaWQrJ1wnKSI+RW5yZWdpc3RyZXI8L2J1dHRvbj48L2Rpdj4nOwogIHZhciBkPWRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdnaW5mbycpO2lmKGQpZC5pbm5lckhUTUw9aDsKIH0pLmNhdGNoKGZ1bmN0aW9uKGUpe3RvYXN0KGUubWVzc2FnZSl9KX0KZnVuY3Rpb24gc2F2ZVNldHVwKGJvdElkLGdpZCl7CiB2YXIgcD1kb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnZl9wcmVmaXgnKSx3PWRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdmX3dlbGNvbWUnKSxsPWRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdmX2xvZ3MnKTsKIHBvc3QoJy9hcGkvYm90cy8nK2JvdElkKycvZ3VpbGRzLycrZ2lkKycvc2V0dGluZ3MnLHtwcmVmaXg6cD9wLnZhbHVlOicnLHdlbGNvbWVDaGFubmVsSWQ6dz93LnZhbHVlOicnLGxvZ0NoYW5uZWxJZDpsP2wudmFsdWU6Jycsb25ib2FyZGVkOnRydWV9KS50aGVuKGZ1bmN0aW9uKCl7dG9hc3QoJ1JlZ2xhZ2VzIGVucmVnaXN0cmVzJyk7cmVmcmVzaCgpfSkuY2F0Y2goZnVuY3Rpb24oZSl7dG9hc3QoZS5tZXNzYWdlKX0pfQpmdW5jdGlvbiB2aWV3R3VpbGRzKCl7CiB2YXIgZz0ob3YmJm92Lmd1aWxkcyl8fFtdOwogdmFyIGg9JzxoMj5TZXJ2ZXVyczwvaDI+PGRpdiBjbGFzcz0iY2FyZCI+JzsKIGgrPWcubGVuZ3RoPyc8dGFibGU+PHRyPjx0aD5TZXJ2ZXVyPC90aD48dGg+Qm90PC90aD48dGg+UHJlZml4ZTwvdGg+PHRoPkV0YXQ8L3RoPjx0aD48L3RoPjwvdHI+JytnLm1hcChmdW5jdGlvbih4KXsKICByZXR1cm4gJzx0cj48dGQ+Jytlc2MoeC5uYW1lKSsnPGRpdiBjbGFzcz0ic3ViIG1vbm8iPicrZXNjKHguaWQpKyc8L2Rpdj48L3RkPjx0ZD4nK2VzYyh4LmJvdE5hbWUpKyc8L3RkPjx0ZCBjbGFzcz0ibW9ubyI+Jytlc2MoeC5wcmVmaXgpKyc8L3RkPjx0ZD4nKygoeC5taXNzaW5nJiZ4Lm1pc3NpbmcubGVuZ3RoKT8nPHNwYW4gY2xhc3M9XCJiYWRnZSBvZmZcIj4nK2VzYyh4Lm1pc3Npbmcuam9pbignLCAnKSkrJzwvc3Bhbj4nOic8c3BhbiBjbGFzcz1cImJhZGdlIG9uXCI+Y29tcGxldDwvc3Bhbj4nKSsnPC90ZD48dGQ+PGJ1dHRvbiBvbmNsaWNrPSJzYXZlUHJlZml4KFwnJyt4LmJvdElkKydcJyxcJycreC5pZCsnXCcpIj5QLjwvYnV0dG9uPiA8YnV0dG9uIG9uY2xpY2s9InJlbWluZChcJycreC5ib3RJZCsnXCcsXCcnK3guaWQrJ1wnKSI+UmFwcGVsZXI8L2J1dHRvbj48L3RkPjwvdHI+J30pLmpvaW4oJycpKyc8L3RhYmxlPic6JzxkaXYgY2xhc3M9InN1YiI+QXVjdW4gc2VydmV1ciBlbnJlZ2lzdHJlIHBvdXIgbGUgbW9tZW50LjwvZGl2Pic7CiBoKz0nPC9kaXY+PGRpdiBjbGFzcz0iY2FyZCIgaWQ9ImdpbmZvIj48L2Rpdj48cCBjbGFzcz0ic3ViIj5MZSBib3V0b24gUmFwcGVsZXIgZW52b2llIHVuIG1lc3NhZ2UgcHJpdmUgYXUgcHJvcHJpZXRhaXJlIGR1IHNlcnZldXIgcG91ciBxdSBpbCBjaG9pc2lzc2Ugc29uIHByZWZpeGUuPC9wPic7CiByZXR1cm4gaH0KZnVuY3Rpb24gdmlld0NvbW11bml0eSgpewogdmFyIGI9KHN0LmJvdHN8fFtdKVswXTsKIGlmKCFiKSByZXR1cm4gJzxoMj5Db21tdW5hdXRlPC9oMj48cCBjbGFzcz0ic3ViIj5BdWN1biBib3QgZW5yZWdpc3RyZS48L3A+JzsKIHZhciBoPSc8aDI+Q29tbXVuYXV0ZTwvaDI+PHAgY2xhc3M9InN1YiI+U2FuY3Rpb25zLCBuaXZlYXV4LCB0aWNrZXRzLCB0aXJhZ2VzIGV0IHRhZ3MgZGUgJytlc2MoYi5uYW1lKSsnLjwvcD48ZGl2IGlkPSJjb20iIGNsYXNzPSJzdWIiPmNoYXJnZW1lbnQuLi48L2Rpdj4nOwogc2V0VGltZW91dChmdW5jdGlvbigpe2FwaSgnL2FwaS9ib3RzLycrYi5pZCsnL2NvbW11bml0eScpLnRoZW4oZnVuY3Rpb24oZCl7CiAgdmFyIGx2bD1mdW5jdGlvbih4KXtyZXR1cm4gTWF0aC5mbG9vcihNYXRoLnNxcnQoeC81MCkpfTsKICB2YXIgbz0nJzsKICBvKz0nPGRpdiBjbGFzcz0iY2FyZCI+PGgzPlNhbmN0aW9ucyByZWNlbnRlcyA8c3BhbiBjbGFzcz0iYmFkZ2UiPicrZC5zYW5jdGlvbnMubGVuZ3RoKyc8L3NwYW4+PC9oMz4nOwogIG8rPWQuc2FuY3Rpb25zLmxlbmd0aD8nPHRhYmxlPjx0cj48dGg+VHlwZTwvdGg+PHRoPk1lbWJyZTwvdGg+PHRoPlJhaXNvbjwvdGg+PHRoPkRhdGU8L3RoPjwvdHI+JytkLnNhbmN0aW9ucy5tYXAoZnVuY3Rpb24ocyl7cmV0dXJuICc8dHI+PHRkPicrZXNjKHMudHlwZSkrJzwvdGQ+PHRkIGNsYXNzPSJtb25vIj4nK2VzYyhzLnRhcmdldElkKSsnPC90ZD48dGQ+Jytlc2Mocy5yZWFzb258fCctJykrJzwvdGQ+PHRkPicrbmV3IERhdGUocy5jcmVhdGVkQXQpLnRvTG9jYWxlRGF0ZVN0cmluZygnZnItRlInKSsnPC90ZD48L3RyPid9KS5qb2luKCcnKSsnPC90YWJsZT4nOic8cCBjbGFzcz0ic3ViIj5BdWN1bmUgc2FuY3Rpb24uPC9wPic7CiAgbys9JzwvZGl2Pic7CiAgbys9JzxkaXYgY2xhc3M9ImNhcmQiPjxoMz5DbGFzc2VtZW50IDxzcGFuIGNsYXNzPSJiYWRnZSI+JytkLmxldmVscy5sZW5ndGgrJzwvc3Bhbj48L2gzPic7CiAgbys9ZC5sZXZlbHMubGVuZ3RoPyc8dGFibGU+PHRyPjx0aD4jPC90aD48dGg+TWVtYnJlPC90aD48dGg+Tml2ZWF1PC90aD48dGg+WFA8L3RoPjwvdHI+JytkLmxldmVscy5tYXAoZnVuY3Rpb24oeCxpKXtyZXR1cm4gJzx0cj48dGQ+JysoaSsxKSsnPC90ZD48dGQgY2xhc3M9Im1vbm8iPicrZXNjKHgudXNlcklkKSsnPC90ZD48dGQ+JytsdmwoeC54cCkrJzwvdGQ+PHRkPicreC54cCsnPC90ZD48L3RyPid9KS5qb2luKCcnKSsnPC90YWJsZT4nOic8cCBjbGFzcz0ic3ViIj5QYXMgZW5jb3JlIGQgYWN0aXZpdGUuPC9wPic7CiAgbys9JzwvZGl2Pic7CiAgbys9JzxkaXYgY2xhc3M9ImNhcmQiPjxoMz5UaWNrZXRzIDxzcGFuIGNsYXNzPSJiYWRnZSI+JytkLnRpY2tldHMubGVuZ3RoKyc8L3NwYW4+PC9oMz4nOwogIG8rPWQudGlja2V0cy5sZW5ndGg/Jzx0YWJsZT48dHI+PHRoPlN1amV0PC90aD48dGg+QXV0ZXVyPC90aD48dGg+RXRhdDwvdGg+PHRoPkRhdGU8L3RoPjwvdHI+JytkLnRpY2tldHMubWFwKGZ1bmN0aW9uKHgpe3JldHVybiAnPHRyPjx0ZD4nK2VzYyh4LnN1YmplY3R8fCctJykrJzwvdGQ+PHRkIGNsYXNzPSJtb25vIj4nK2VzYyh4LnVzZXJJZCkrJzwvdGQ+PHRkPicrZXNjKHguc3RhdHVzKSsnPC90ZD48dGQ+JytuZXcgRGF0ZSh4LmNyZWF0ZWRBdCkudG9Mb2NhbGVEYXRlU3RyaW5nKCdmci1GUicpKyc8L3RkPjwvdHI+J30pLmpvaW4oJycpKyc8L3RhYmxlPic6JzxwIGNsYXNzPSJzdWIiPkF1Y3VuIHRpY2tldC48L3A+JzsKICBvKz0nPC9kaXY+JzsKICBvKz0nPGRpdiBjbGFzcz0iY2FyZCI+PGgzPlRpcmFnZXMgPHNwYW4gY2xhc3M9ImJhZGdlIj4nK2QuZ2l2ZWF3YXlzLmxlbmd0aCsnPC9zcGFuPjwvaDM+JzsKICBvKz1kLmdpdmVhd2F5cy5sZW5ndGg/Jzx0YWJsZT48dHI+PHRoPlByaXg8L3RoPjx0aD5HYWduYW50czwvdGg+PHRoPkZpbjwvdGg+PC90cj4nK2QuZ2l2ZWF3YXlzLm1hcChmdW5jdGlvbih4KXtyZXR1cm4gJzx0cj48dGQ+Jytlc2MoeC5wcml6ZSkrJzwvdGQ+PHRkPicreC53aW5uZXJzKyc8L3RkPjx0ZD4nKyh4LmVuZGVkPyd0ZXJtaW5lJzpuZXcgRGF0ZSh4LmVuZHNBdCkudG9Mb2NhbGVTdHJpbmcoJ2ZyLUZSJykpKyc8L3RkPjwvdHI+J30pLmpvaW4oJycpKyc8L3RhYmxlPic6JzxwIGNsYXNzPSJzdWIiPkF1Y3VuIHRpcmFnZS48L3A+JzsKICBvKz0nPC9kaXY+JzsKICBvKz0nPGRpdiBjbGFzcz0iY2FyZCI+PGgzPlRhZ3MgPHNwYW4gY2xhc3M9ImJhZGdlIj4nK2QudGFncy5sZW5ndGgrJzwvc3Bhbj48L2gzPjxwIGNsYXNzPSJzdWIiPicrZC50YWdzLm1hcChmdW5jdGlvbih4KXtyZXR1cm4gJyMnK2VzYyh4Lm5hbWUpKycgKCcreC51c2VzKycpJ30pLmpvaW4oJywgJykrJzwvcD48L2Rpdj4nOwogIHZhciBlbD1kb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnY29tJyk7IGlmKGVsKSBlbC5pbm5lckhUTUw9bzsKIH0pLmNhdGNoKGZ1bmN0aW9uKGUpe3ZhciBlbD1kb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnY29tJyk7IGlmKGVsKSBlbC50ZXh0Q29udGVudD1lLm1lc3NhZ2V9KX0sNjApOwogcmV0dXJuIGh9CmZ1bmN0aW9uIHZpZXdMaWNlbmNlcygpewogdmFyIGg9JzxoMj5MaWNlbmNlczwvaDI+PGRpdiBjbGFzcz0iY2FyZCI+PHRhYmxlPjx0cj48dGg+Qm90PC90aD48dGg+Q2xlPC90aD48dGg+UGxhbjwvdGg+PHRoPjwvdGg+PC90cj4nOwogaCs9c3QuYm90cy5tYXAoZnVuY3Rpb24oYil7cmV0dXJuICc8dHI+PHRkPicrZXNjKGIubmFtZSkrJzwvdGQ+PHRkIGNsYXNzPSJtb25vIj4nK2VzYyhiLmxpY2VuY2V8fCctJykrJzwvdGQ+PHRkPicrKGIucGxhbj09PSdwcmVtaXVtJz8ncHJlbWl1bSc6J2dyYXR1aXQnKSsnPC90ZD48dGQ+JysoYi5wbGFuPT09J3ByZW1pdW0nPyc8YnV0dG9uIG9uY2xpY2s9InNldFBsYW4oXCcnK2IuaWQrJ1wnLFwnZnJlZVwnKSI+UmVwYXNzZXIgZ3JhdHVpdDwvYnV0dG9uPic6JzxidXR0b24gb25jbGljaz0ic2V0UGxhbihcJycrYi5pZCsnXCcsXCdwcmVtaXVtXCcpIj5QYXNzZXIgcHJlbWl1bTwvYnV0dG9uPicpKyc8L3RkPjwvdHI+J30pLmpvaW4oJycpOwogaCs9JzwvdGFibGU+PC9kaXY+PHAgY2xhc3M9InN1YiI+Q2hhcXVlIGJvdCByZWNvaXQgdW5lIGNsZSB1bmlxdWUgYSBzYSBjcmVhdGlvbiwgYWN0aXZlZSBhdXRvbWF0aXF1ZW1lbnQgcXVhbmQgaWwgcmVqb2ludCB1biBzZXJ2ZXVyLiBMZSBwbGFuIGdyYXR1aXQgcmVzdGVyYSBsaW1pdGUgZW4gbm9tYnJlIGRlIHNlcnZldXJzLjwvcD4nOwogcmV0dXJuIGh9CmZ1bmN0aW9uIHZpZXdKb3VybmFsKCl7CiB2YXIgZT0oc3QuZXZlbnRzfHxbXSkubWFwKGZ1bmN0aW9uKHgpe3JldHVybiBuZXcgRGF0ZSh4LmF0KS50b0xvY2FsZVN0cmluZygpKycgICAnK3gudGV4dH0pLmpvaW4oJ1xuJyk7CiByZXR1cm4gJzxoMj5Kb3VybmFsPC9oMj48cHJlPicrZXNjKGV8fCdyaWVuIHBvdXIgbGUgbW9tZW50JykrJzwvcHJlPid9CmZ1bmN0aW9uIHZpZXdEZXBsb3koKXsKIHZhciBoPSc8aDI+RGVwbG9pZW1lbnQ8L2gyPjxkaXYgY2xhc3M9ImdyaWQiPic7CiBoKz0nPGRpdiBjbGFzcz0iY2FyZCI+PGgzPlZlcnNpb24gZW4gbGlnbmU8L2gzPjxkaXYgY2xhc3M9Imt2Ij48c3Bhbj5Cb3RzPC9zcGFuPjxzcGFuPicrc3QudG90YWwrJzwvc3Bhbj48c3Bhbj5FbiBsaWduZTwvc3Bhbj48c3Bhbj4nK3N0Lm9ubGluZSsnPC9zcGFuPjxzcGFuPlZlcnNpb248L3NwYW4+PHNwYW4+Jysob3Y/ZXNjKG92LnZlcnNpb24pOictJykrJzwvc3Bhbj48c3Bhbj5EZW1hcnJlIGRlcHVpczwvc3Bhbj48c3Bhbj4nKyhvdj9mbXRVcChvdi51cHRpbWVTZWMpOictJykrJzwvc3Bhbj48L2Rpdj48ZGl2IGNsYXNzPSJyb3ciPjxidXR0b24gY2xhc3M9InByaW1hcnkiIG9uY2xpY2s9ImRlcGxveU5vdygpIj5EZXBsb3llciBsYSBkZXJuaWVyZSB2ZXJzaW9uPC9idXR0b24+PC9kaXY+PHAgY2xhc3M9InN1YiI+TGUgYm91dG9uIGRlbWFuZGUgdW4gcmVkZXBsb2llbWVudCBhIFJlbmRlci4gSWwgZmF1dCBERVBMT1lfSE9PS19VUkwgZGFucyBsZXMgdmFyaWFibGVzIGR1IHNlcnZpY2UuPC9wPjwvZGl2Pic7CiBoKz0nPGRpdiBjbGFzcz0iY2FyZCI+PGgzPkNvbnNlaWwgZ3JhdHVpY2llbDwvaDM+PHAgY2xhc3M9InN1YiI+U3VyIGxlIHBsYW4gZ3JhdHVpdCwgUmVuZGVyIGVuZG9ydCBsZSBzZXJ2aWNlIGFwcmVzIDE1IG1pbnV0ZXMgc2FucyB0cmFmaWMuIExlcyBwaW5ncyBhdXRvbWF0aXF1ZXMgbGUgZ2FyZGVudCBldmVpbGxlLCBtYWlzIHVuIHZyYWkgMjQvNyBkZW1hbmRlIGxlIHBsYW4gU3RhcnRlciBhIDcgZG9sbGFycyBwYXIgbW9pcy48L3A+PC9kaXY+PC9kaXY+JzsKIHJldHVybiBofQpmdW5jdGlvbiB2aWV3U2V0dGluZ3MoKXsKIHZhciBoPSc8aDI+UmVnbGFnZXM8L2gyPjxkaXYgY2xhc3M9ImNhcmQiPjxoMz5TZWN1cml0ZTwvaDM+PHVsIGNsYXNzPSJzdWIiIHN0eWxlPSJwYWRkaW5nLWxlZnQ6MThweDtsaW5lLWhlaWdodDoxLjkiPjxsaT5MZXMgdG9rZW5zIERpc2NvcmQgc29udCBjaGlmZnJlcyBlbiBiYXNlIGV0IG5lIHNvcnRlbnQgamFtYWlzIGR1IHNlcnZldXIuPC9saT48bGk+TGEgc2Vzc2lvbiBkdSBwYW5uZWF1IGVzdCB1biBjb29raWUgc2lnbmUsIHZhbGFibGUgNyBqb3Vycy48L2xpPjxsaT44IHRlbnRhdGl2ZXMgZGUgY29ubmV4aW9uIHJhdGVlcyBibG9xdWVudCBsIGFkcmVzc2UgMTUgbWludXRlcy48L2xpPjwvdWw+PC9kaXY+JzsKIGgrPSc8ZGl2IGNsYXNzPSJjYXJkIj48aDM+VmFyaWFibGVzIGF0dGVuZHVlcyBkYW5zIFJlbmRlcjwvaDM+PGRpdiBjbGFzcz0ic3ViIG1vbm8iPkRBVEFCQVNFX1VSTCwgQURNSU5fVE9LRU4sIEJPVF9FTkNSWVBUSU9OX0tFWSwgTU9EVUxFU19ESVIsIExPR19MRVZFTCwgREVQTE9ZX0hPT0tfVVJMPC9kaXY+PC9kaXY+JzsKIHJldHVybiBofQpmdW5jdGlvbiByZW5kZXIoKXsKIHZhciBhcHA9ZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2FwcCcpO2lmKCFhcHApcmV0dXJuOwogdmFyIGJvZHk9dGFiPT09J3NlcnZldXJzJz92aWV3R3VpbGRzKCk6dGFiPT09J2NvbW11bmF1dGUnP3ZpZXdDb21tdW5pdHkoKTp0YWI9PT0nbGljZW5jZXMnP3ZpZXdMaWNlbmNlcygpOnRhYj09PSdqb3VybmFsJz92aWV3Sm91cm5hbCgpOnRhYj09PSdkZXBsb2llbWVudCc/dmlld0RlcGxveSgpOnRhYj09PSdyZWdsYWdlcyc/dmlld1NldHRpbmdzKCk6dmlld0JvdHMoKTsKIGFwcC5pbm5lckhUTUw9aGVhZGVyKCkrJzxtYWluPicrYm9keSsnPC9tYWluPid9CmZ1bmN0aW9uIHJlZnJlc2goKXtpZihsb2NhdGlvbi5wYXRobmFtZS5pbmRleE9mKCcvYm90LycpPT09MClyZXR1cm4gbG9hZEJvdCgpOwogUHJvbWlzZS5hbGwoW2FwaSgnL2FwaS9zdGF0ZScpLGFwaSgnL2FwaS9vdmVydmlldycpXSkudGhlbihmdW5jdGlvbihyKXtzdD1yWzBdO292PXJbMV07cmVuZGVyKCl9KS5jYXRjaChmdW5jdGlvbigpe30pfQpmdW5jdGlvbiBsb2FkQm90KCl7CiB2YXIgaWQ9bG9jYXRpb24ucGF0aG5hbWUuc3BsaXQoJy8nKVsyXTsKIGFwaSgnL2FwaS9ib3RzLycraWQpLnRoZW4oZnVuY3Rpb24oZCl7CiAgdmFyIGI9ZC5ib3Q7CiAgdmFyIGg9JzxoZWFkZXI+PGgxPjxhIGhyZWY9Ii8iPk5vbWl0ZTwvYT48L2gxPjxzcGFuIGNsYXNzPSJwaWxsJysoYi5vbmxpbmU/JyBvbic6JycpKyciPicrKGIub25saW5lPydlbiBsaWduZSc6J2hvcnMgbGlnbmUnKSsnPC9zcGFuPjxzcGFuIGNsYXNzPSJzcCI+PC9zcGFuPjxidXR0b24gb25jbGljaz0ibG9nb3V0KCkiPlF1aXR0ZXI8L2J1dHRvbj48L2hlYWRlcj48ZGl2IGlkPSJ0b2FzdCIgY2xhc3M9InRvYXN0Ij48L2Rpdj4nOwogIGgrPSc8bWFpbj48cD48YSBjbGFzcz0iYnRuIiBocmVmPSIvIj5SZXRvdXIgYXV4IGJvdHM8L2E+PC9wPjxoMj4nK2VzYyhiLm5hbWUpKyc8L2gyPjxkaXYgY2xhc3M9ImdyaWQiPic7CiAgaCs9JzxkaXYgY2xhc3M9ImNhcmQiPjxoMz5FdGF0PC9oMz48ZGl2IGNsYXNzPSJzdWIiPicrZXNjKGIudGFnfHwnamFtYWlzIGNvbm5lY3RlJykrJzwvZGl2PjxkaXYgY2xhc3M9Imt2Ij48c3Bhbj5JZGVudGlmaWFudDwvc3Bhbj48c3BhbiBjbGFzcz0ibW9ubyI+Jytlc2MoYi5pZCkrJzwvc3Bhbj48c3Bhbj5TZXJ2ZXVyczwvc3Bhbj48c3Bhbj4nK2IuZ3VpbGRzKyc8L3NwYW4+PHNwYW4+RW4gbGlnbmUgZGVwdWlzPC9zcGFuPjxzcGFuPicrZm10VXAoYi51cHRpbWVTZWMpKyc8L3NwYW4+PHNwYW4+VmVyc2lvbjwvc3Bhbj48c3Bhbj4nK2VzYyhiLnZlcnNpb24pKyc8L3NwYW4+PC9kaXY+PGRpdiBjbGFzcz0icm93Ij4nOwogIGlmKGIub25saW5lKXtoKz0nPGJ1dHRvbiBvbmNsaWNrPSJhY3QoXCcnK2IuaWQrJ1wnLFwnc3RvcFwnKSI+QXJyZXRlcjwvYnV0dG9uPjxidXR0b24gb25jbGljaz0iYWN0KFwnJytiLmlkKydcJyxcJ3Jlc3RhcnRcJykiPlJlZGVtYXJyZXI8L2J1dHRvbj4nfWVsc2V7aCs9JzxidXR0b24gY2xhc3M9InByaW1hcnkiIG9uY2xpY2s9ImFjdChcJycrYi5pZCsnXCcsXCdzdGFydFwnKSI+RGVtYXJyZXI8L2J1dHRvbj4nfQogIGlmKGIuaW52aXRlKXtoKz0nPGEgY2xhc3M9ImJ0biIgaHJlZj0iJytlc2MoYi5pbnZpdGUpKyciIHRhcmdldD0iX2JsYW5rIiByZWw9Im5vb3BlbmVyIj5JbnZpdGVyPC9hPid9CiAgaCs9JzwvZGl2PjxkaXYgY2xhc3M9InJvdyI+PGJ1dHRvbiBvbmNsaWNrPSJyZW5hbWVCb3QoXCcnK2IuaWQrJ1wnKSI+UmVub21tZXI8L2J1dHRvbj48YnV0dG9uIG9uY2xpY2s9InJvdGF0ZVRva2VuKFwnJytiLmlkKydcJykiPk5vdXZlYXUgdG9rZW48L2J1dHRvbj48YnV0dG9uIGNsYXNzPSJkYW5nZXIiIG9uY2xpY2s9ImRlbEJvdChcJycrYi5pZCsnXCcsXCcnK2VzYyhiLm5hbWUpLnJlcGxhY2UoLycvZywnJykrJ1wnKSI+U3VwcHJpbWVyPC9idXR0b24+PC9kaXY+PC9kaXY+JzsKICBoKz0nPGRpdiBjbGFzcz0iY2FyZCI+PGgzPkxpY2VuY2U8L2gzPjxkaXYgY2xhc3M9Im1vbm8iIHN0eWxlPSJmb250LXNpemU6MTVweDttYXJnaW46NnB4IDAiPicrZXNjKGIubGljZW5jZXx8J2VuIGF0dGVudGUnKSsnPC9kaXY+PGRpdiBjbGFzcz0ic3ViIj5QbGFuICcrKGIucGxhbj09PSdwcmVtaXVtJz8ncHJlbWl1bSc6J2dyYXR1aXQnKSsnPC9kaXY+PGRpdiBjbGFzcz0icm93Ij48YnV0dG9uIG9uY2xpY2s9ImNvcHlUZXh0KFwnJytlc2MoYi5saWNlbmNlfHwnJykrJ1wnKSI+Q29waWVyPC9idXR0b24+JysoYi5wbGFuPT09J3ByZW1pdW0nPyc8YnV0dG9uIG9uY2xpY2s9InNldFBsYW4oXCcnK2IuaWQrJ1wnLFwnZnJlZVwnKSI+UmVwYXNzZXIgZ3JhdHVpdDwvYnV0dG9uPic6JzxidXR0b24gb25jbGljaz0ic2V0UGxhbihcJycrYi5pZCsnXCcsXCdwcmVtaXVtXCcpIj5QYXNzZXIgcHJlbWl1bTwvYnV0dG9uPicpKyc8L2Rpdj48L2Rpdj4nOwogIGgrPSc8ZGl2IGNsYXNzPSJjYXJkIj48aDM+UHJlZml4ZTwvaDM+PGRpdiBjbGFzcz0ic3ViIj5QYXIgZGVmYXV0IDogPGI+Jytlc2MoYi5wcmVmaXgpKyc8L2I+LiBDaGFxdWUgc2VydmV1ciBhIGxlIHNpZW4sIGNob2lzaSBhIGwgYWN0aXZhdGlvbi48L2Rpdj48L2Rpdj48L2Rpdj4nOwogIGgrPSc8aDI+TW9kdWxlczwvaDI+PGRpdiBjbGFzcz0iY2FyZCI+JysoZC5tb2R1bGVzfHxbXSkubWFwKGZ1bmN0aW9uKG0pe3JldHVybiAnPGRpdiBjbGFzcz0ic3ciPjxkaXY+PGRpdj4nK2VzYyhtLmxhYmVsKSsnIDxzcGFuIGNsYXNzPSJiYWRnZSI+JyttLmNvdW50KycgY29tbWFuZGVzPC9zcGFuPjwvZGl2PjxkaXYgY2xhc3M9InN1YiI+Jytlc2MobS5kZXNjKSsnPC9kaXY+PC9kaXY+PGRpdiBjbGFzcz0idG9nJysobS5lbmFibGVkPycgb24nOicnKSsnIiBvbmNsaWNrPSJzZXRNb2QoXCcnK2IuaWQrJ1wnLFwnJyttLm5hbWUrJ1wnLCcrKG0uZW5hYmxlZD8nZmFsc2UnOid0cnVlJykrJykiPjxiPjwvYj48L2Rpdj48L2Rpdj4nfSkuam9pbignJykrJzwvZGl2Pic7CiAgaCs9JzxoMj5TZXJ2ZXVyczwvaDI+PGRpdiBjbGFzcz0iY2FyZCI+JzsKICBoKz1kLmd1aWxkcyYmZC5ndWlsZHMubGVuZ3RoPyc8dGFibGU+PHRyPjx0aD5TZXJ2ZXVyPC90aD48dGg+SWRlbnRpZmlhbnQ8L3RoPjx0aD5QcmVmaXhlPC90aD48dGg+PC90aD48L3RyPicrZC5ndWlsZHMubWFwKGZ1bmN0aW9uKGcpe3JldHVybiAnPHRyPjx0ZD4nK2VzYyhnLm5hbWUpKyc8L3RkPjx0ZCBjbGFzcz0ibW9ubyI+Jytlc2MoZy5pZCkrJzwvdGQ+PHRkIGNsYXNzPSJtb25vIj4nK2VzYyhnLnByZWZpeCkrJzwvdGQ+PHRkPjxidXR0b24gb25jbGljaz0ic2F2ZVByZWZpeChcJycrYi5pZCsnXCcsXCcnK2cuaWQrJ1wnKSI+Q2hhbmdlcjwvYnV0dG9uPiA8YnV0dG9uIG9uY2xpY2s9InJlbWluZChcJycrYi5pZCsnXCcsXCcnK2cuaWQrJ1wnKSI+UmFwcGVsZXI8L2J1dHRvbj48L3RkPjwvdHI+J30pLmpvaW4oJycpKyc8L3RhYmxlPic6JzxkaXYgY2xhc3M9InN1YiI+QXVjdW4gc2VydmV1ci4gVXRpbGlzZSBJbnZpdGVyLjwvZGl2Pic7CiAgaCs9JzwvZGl2PjxoMj5Kb3VybmFsPC9oMj48cHJlPicrZXNjKChkLmV2ZW50c3x8W10pLm1hcChmdW5jdGlvbihlKXtyZXR1cm4gbmV3IERhdGUoZS5hdCkudG9Mb2NhbGVUaW1lU3RyaW5nKCkrJyAgJytlLnRleHR9KS5qb2luKCdcbicpfHwncmllbiBwb3VyIGxlIG1vbWVudCcpKyc8L3ByZT48L21haW4+JzsKICBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnYXBwJykuaW5uZXJIVE1MPWg7ZG9jdW1lbnQudGl0bGU9J05vbWl0ZSAtICcrYi5uYW1lOwogfSkuY2F0Y2goZnVuY3Rpb24oZSl7ZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2FwcCcpLmlubmVySFRNTD0nPG1haW4+PGRpdiBjbGFzcz0iY2FyZCI+PGRpdiBjbGFzcz0ic3ViIj4nK2VzYyhlLm1lc3NhZ2UpKyc8L2Rpdj48L2Rpdj48L21haW4+J30pfQpmdW5jdGlvbiByb3V0ZSgpe3RhYj0obG9jYXRpb24uaGFzaHx8JyNib3RzJykuc2xpY2UoMSl8fCdib3RzJztyZW5kZXIoKX0KZG9jdW1lbnQuYWRkRXZlbnRMaXN0ZW5lcignRE9NQ29udGVudExvYWRlZCcsZnVuY3Rpb24oKXsKIGlmKGxvY2F0aW9uLnBhdGhuYW1lLmluZGV4T2YoJy9ib3QvJyk9PT0wKXtsb2FkQm90KCk7c2V0SW50ZXJ2YWwobG9hZEJvdCw4MDAwKTtyZXR1cm59CiByb3V0ZSgpO3dpbmRvdy5hZGRFdmVudExpc3RlbmVyKCdoYXNoY2hhbmdlJyxyb3V0ZSk7CiBhcGkoJy9hcGkvc3RhdGUnKS50aGVuKGZ1bmN0aW9uKHMpe3N0PXM7cmVuZGVyKCl9KS5jYXRjaChmdW5jdGlvbigpe30pOwogc2V0SW50ZXJ2YWwoZnVuY3Rpb24oKXthcGkoJy9hcGkvc3RhdGUnKS50aGVuKGZ1bmN0aW9uKHMpe3N0PXM7aWYodGFiIT09J2JvdHMnfHx0cnVlKXJlbmRlcigpfSkuY2F0Y2goZnVuY3Rpb24oKXt9KX0sODAwMCk7CiBzZXRJbnRlcnZhbChmdW5jdGlvbigpe2FwaSgnL2FwaS9vdmVydmlldycpLnRoZW4oZnVuY3Rpb24obyl7b3Y9bztpZih0YWI9PT0nc2VydmV1cnMnfHx0YWI9PT0nZGVwbG9pZW1lbnQnKXJlbmRlcigpfSkuY2F0Y2goZnVuY3Rpb24oKXt9KX0sMTUwMDApfSk=', 'base64').toString('utf8');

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

      const rgr = path.match(/^\/api\/bots\/([^/]+)\/guilds\/([^/]+)\/roles$/);
      if (rgr && req.method === 'GET') {
        try {
          const roles = bots.rolesOf(rgr[1]!, rgr[2]!);
          return send(res, 200, { guild: rgr[2], roles });
        } catch (err) {
          return send(res, 400, { error: String(err instanceof Error ? err.message : err) });
        }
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
