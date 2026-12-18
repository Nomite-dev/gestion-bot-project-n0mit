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
const APP_JS = Buffer.from('dmFyIHN0PXtvbmxpbmU6MCx0b3RhbDowLGJvdHM6W10sZXZlbnRzOltdfSxvdj1udWxsLHRhYj0nYm90cyc7CmZ1bmN0aW9uIGVzYyh0KXtyZXR1cm4gU3RyaW5nKHQ9PW51bGw/Jyc6dCkucmVwbGFjZSgvJi9nLCcmYW1wOycpLnJlcGxhY2UoLzwvZywnJmx0OycpLnJlcGxhY2UoLz4vZywnJmd0OycpLnJlcGxhY2UoLyIvZywnJnF1b3Q7Jyl9CmZ1bmN0aW9uIGZtdFVwKHMpe2lmKCFzfHxzPDApcmV0dXJuICctJzt2YXIgZD1NYXRoLmZsb29yKHMvODY0MDApO3MtPWQqODY0MDA7dmFyIGg9TWF0aC5mbG9vcihzLzM2MDApO3MtPWgqMzYwMDt2YXIgbT1NYXRoLmZsb29yKHMvNjApO2lmKGQ+MClyZXR1cm4gZCsnIGogJytoKycgaCc7aWYoaD4wKXJldHVybiBoKycgaCAnK1N0cmluZyhtKS5wYWRTdGFydCgyLCcwJyk7cmV0dXJuIG0rJyBtaW4nfQpmdW5jdGlvbiBhcGkocCxvcHQpe3JldHVybiBmZXRjaChwLG9wdCkudGhlbihmdW5jdGlvbihyKXtpZihyLnN0YXR1cz09PTQwMSl7bG9jYXRpb24uaHJlZj0nL2xvZ2luJzt0aHJvdyBuZXcgRXJyb3IoJ3Nlc3Npb24nKX1yZXR1cm4gci5qc29uKCkudGhlbihmdW5jdGlvbihqKXtpZihyLm9rKXJldHVybiBqO3Rocm93IG5ldyBFcnJvcihqLmVycm9yfHwoJ2VycmV1ciAnK3Iuc3RhdHVzKSl9KX0pfQpmdW5jdGlvbiBwb3N0KHAsYil7cmV0dXJuIGFwaShwLHttZXRob2Q6J1BPU1QnLGhlYWRlcnM6eydDb250ZW50LVR5cGUnOidhcHBsaWNhdGlvbi9qc29uJ30sYm9keTpKU09OLnN0cmluZ2lmeShifHx7fSl9KX0KZnVuY3Rpb24gdG9hc3QobSl7dmFyIHQ9ZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ3RvYXN0Jyk7aWYoIXQpcmV0dXJuO3QudGV4dENvbnRlbnQ9bTt0LmNsYXNzTmFtZT0ndG9hc3Qgb24nO2NsZWFyVGltZW91dCh0Ll9oKTt0Ll9oPXNldFRpbWVvdXQoZnVuY3Rpb24oKXt0LmNsYXNzTmFtZT0ndG9hc3QnfSwzNTAwKX0KZnVuY3Rpb24gbG9nb3V0KCl7cG9zdCgnL2FwaS9sb2dvdXQnKS50aGVuKGZ1bmN0aW9uKCl7bG9jYXRpb24uaHJlZj0nL2xvZ2luJ30pLmNhdGNoKGZ1bmN0aW9uKCl7bG9jYXRpb24uaHJlZj0nL2xvZ2luJ30pfQpmdW5jdGlvbiBhY3QoaWQsYSl7cG9zdCgnL2FwaS9ib3RzLycraWQrJy8nK2EpLnRoZW4oZnVuY3Rpb24oKXt0b2FzdCgnRmFpdCcpO3JlZnJlc2goKX0pLmNhdGNoKGZ1bmN0aW9uKGUpe3RvYXN0KGUubWVzc2FnZSl9KX0KZnVuY3Rpb24gZGVsQm90KGlkLG4pe2lmKCFjb25maXJtKCdTdXBwcmltZXIgJytuKycgPyBMZSB0b2tlbiBzZXJhIGVmZmFjZS4nKSlyZXR1cm47YWN0KGlkLCdkZWxldGUnKX0KZnVuY3Rpb24gcmVuYW1lQm90KGlkKXt2YXIgbj1wcm9tcHQoJ05vdXZlYXUgbm9tIGR1IGJvdCcpO2lmKCFuKXJldHVybjtwb3N0KCcvYXBpL2JvdHMvJytpZCsnL3JlbmFtZScse25hbWU6bn0pLnRoZW4oZnVuY3Rpb24oKXt0b2FzdCgnUmVub21tZScpO3JlZnJlc2goKX0pLmNhdGNoKGZ1bmN0aW9uKGUpe3RvYXN0KGUubWVzc2FnZSl9KX0KZnVuY3Rpb24gcm90YXRlVG9rZW4oaWQpe3ZhciB2PXByb21wdCgnTm91dmVhdSB0b2tlbiBEaXNjb3JkIChpbCByZW1wbGFjZSBsIGFuY2llbiknKTtpZighdilyZXR1cm47cG9zdCgnL2FwaS9ib3RzLycraWQrJy90b2tlbicse3Rva2VuOnZ9KS50aGVuKGZ1bmN0aW9uKCl7dG9hc3QoJ1Rva2VuIHJlbXBsYWNlLCBib3QgcmVsYW5jZScpO3JlZnJlc2goKX0pLmNhdGNoKGZ1bmN0aW9uKGUpe3RvYXN0KGUubWVzc2FnZSl9KX0KZnVuY3Rpb24gYWRkQm90KGYpe3Bvc3QoJy9hcGkvYm90cycse25hbWU6Zi5uYW1lLnZhbHVlLHRva2VuOmYudG9rZW4udmFsdWV9KS50aGVuKGZ1bmN0aW9uKCl7Zi5yZXNldCgpO3RvYXN0KCdCb3QgYWpvdXRlJyk7cmVmcmVzaCgpfSkuY2F0Y2goZnVuY3Rpb24oZSl7dG9hc3QoZS5tZXNzYWdlKX0pO3JldHVybiBmYWxzZX0KZnVuY3Rpb24gZGVwbG95Tm93KCl7cG9zdCgnL2FwaS91cGRhdGUnKS50aGVuKGZ1bmN0aW9uKGope3RvYXN0KGoubWVzc2FnZXx8J0RlcGxvaWVtZW50IGxhbmNlJyl9KS5jYXRjaChmdW5jdGlvbihlKXt0b2FzdChlLm1lc3NhZ2UpfSl9CmZ1bmN0aW9uIGNvcHlUZXh0KHQpe2lmKG5hdmlnYXRvci5jbGlwYm9hcmQpe25hdmlnYXRvci5jbGlwYm9hcmQud3JpdGVUZXh0KHQpO3RvYXN0KCdDb3BpZScpfWVsc2UgcHJvbXB0KCdDb3BpZXInLHQpfQpmdW5jdGlvbiBzZXRNb2QoaWQsbmFtZSxvbil7cG9zdCgnL2FwaS9ib3RzLycraWQrJy9tb2R1bGVzLycrZW5jb2RlVVJJQ29tcG9uZW50KG5hbWUpLHtlbmFibGVkOm9ufSkudGhlbihmdW5jdGlvbigpe3RvYXN0KG9uPydNb2R1bGUgYWN0aXZlJzonTW9kdWxlIGNvdXBlJyk7bG9hZEJvdCgpfSkuY2F0Y2goZnVuY3Rpb24oZSl7dG9hc3QoZS5tZXNzYWdlKX0pfQpmdW5jdGlvbiBzZXRQbGFuKGlkLHBsYW4pe3Bvc3QoJy9hcGkvYm90cy8nK2lkKycvcGxhbicse3BsYW46cGxhbn0pLnRoZW4oZnVuY3Rpb24oKXt0b2FzdCgnUGxhbiBtaXMgYSBqb3VyJyk7cmVmcmVzaCgpfSkuY2F0Y2goZnVuY3Rpb24oZSl7dG9hc3QoZS5tZXNzYWdlKX0pfQpmdW5jdGlvbiBzYXZlUHJlZml4KGlkLGdpZCl7dmFyIHY9cHJvbXB0KCdQcmVmaXhlIHBvdXIgY2Ugc2VydmV1ciAoMyBjYXJhY3RlcmVzIG1heCknKTtpZighdilyZXR1cm47cG9zdCgnL2FwaS9ib3RzLycraWQrJy9ndWlsZHMvJytnaWQrJy9wcmVmaXgnLHtwcmVmaXg6dn0pLnRoZW4oZnVuY3Rpb24oKXt0b2FzdCgnUHJlZml4ZSBlbnJlZ2lzdHJlJyk7cmVmcmVzaCgpfSkuY2F0Y2goZnVuY3Rpb24oZSl7dG9hc3QoZS5tZXNzYWdlKX0pfQpmdW5jdGlvbiBzaG93Um9sZXMoaWQsZ2lkKXsKIGFwaSgnL2FwaS9ib3RzLycraWQrJy9ndWlsZHMvJytnaWQrJy9yb2xlcycpLnRoZW4oZnVuY3Rpb24ocil7CiAgdmFyIGg9JzxoMz5Sb2xlcyBkdSBzZXJ2ZXVyPC9oMz48dGFibGU+PHRyPjx0aD5Sb2xlPC90aD48dGg+TWVtYnJlczwvdGg+PC90cj4nK3Iucm9sZXMubWFwKGZ1bmN0aW9uKHgpe3JldHVybiAnPHRyPjx0ZD4nK2VzYyh4Lm5hbWUpKyc8L3RkPjx0ZD4nK3gubWVtYmVycysnPC90ZD48L3RyPid9KS5qb2luKCcnKSsnPC90YWJsZT4nOwogIHZhciBkPWRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdnaW5mbycpO2lmKGQpZC5pbm5lckhUTUw9aDtlbHNlIHRvYXN0KCdwYW5uZWF1IGluZGlzcG9uaWJsZScpOwogfSkuY2F0Y2goZnVuY3Rpb24oZSl7dG9hc3QoZS5tZXNzYWdlKX0pfQpmdW5jdGlvbiBxdWl0R3VpbGQoaWQsZ2lkLG4pe2lmKCFjb25maXJtKCdGYWlyZSBxdWl0dGVyICcrbisnID8gTGUgYm90IG5lIHJldmllbmRyYSBxdWUgc2kgdHUgbGUgcmVpbnZpdGVzLicpKXJldHVybjtwb3N0KCcvYXBpL2JvdHMvJytpZCsnL2d1aWxkcy8nK2dpZCsnL2xlYXZlJyx7fSkudGhlbihmdW5jdGlvbigpe3RvYXN0KCdCb3QgcmV0aXJlIGR1IHNlcnZldXInKTtyZWZyZXNoKCl9KS5jYXRjaChmdW5jdGlvbihlKXt0b2FzdChlLm1lc3NhZ2UpfSl9CmZ1bmN0aW9uIHJlbWluZChpZCxnaWQpe3Bvc3QoJy9hcGkvYm90cy8nK2lkKycvZ3VpbGRzLycrZ2lkKycvcmVtaW5kJykudGhlbihmdW5jdGlvbigpe3RvYXN0KCdNZXNzYWdlIGVudm95ZSBhdSBwcm9wcmlldGFpcmUnKX0pLmNhdGNoKGZ1bmN0aW9uKGUpe3RvYXN0KGUubWVzc2FnZSl9KX0KZnVuY3Rpb24gaGVhZGVyKCl7CiB2YXIgdGFicz1bWydib3RzJywnQm90cyddLFsnc2VydmV1cnMnLCdTZXJ2ZXVycyddLFsnbGljZW5jZXMnLCdMaWNlbmNlcyddLFsnam91cm5hbCcsJ0pvdXJuYWwnXSxbJ2RlcGxvaWVtZW50JywnRGVwbG9pZW1lbnQnXSxbJ3JlZ2xhZ2VzJywnUmVnbGFnZXMnXV07CiB2YXIgaD0nPGhlYWRlcj48aDE+PGEgaHJlZj0iLyI+Tm9taXRlPC9hPjwvaDE+PHNwYW4gY2xhc3M9InBpbGwnKyhzdC5vbmxpbmU+MD8nIG9uJzonJykrJyI+JytzdC5vbmxpbmUrJyAvICcrc3QudG90YWwrJyBlbiBsaWduZTwvc3Bhbj48c3BhbiBjbGFzcz0ic3AiPjwvc3Bhbj48YnV0dG9uIG9uY2xpY2s9ImxvZ291dCgpIj5RdWl0dGVyPC9idXR0b24+PC9oZWFkZXI+JzsKIGgrPSc8bmF2IGNsYXNzPSJ0YWJzIj4nK3RhYnMubWFwKGZ1bmN0aW9uKHgpe3JldHVybiAnPGEgY2xhc3M9InRhYicrKHRhYj09PXhbMF0/JyBvbic6JycpKyciIGhyZWY9IiMnK3hbMF0rJyI+Jyt4WzFdKyc8L2E+J30pLmpvaW4oJycpKyc8L25hdj48ZGl2IGlkPSJ0b2FzdCIgY2xhc3M9InRvYXN0Ij48L2Rpdj4nOwogcmV0dXJuIGh9CmZ1bmN0aW9uIGNhcmQoYil7CiB2YXIgaD0nPGRpdiBjbGFzcz0iY2FyZCI+PGRpdiBjbGFzcz0icm93IiBzdHlsZT0ibWFyZ2luOjAiPjxoMyBzdHlsZT0iZmxleDoxO21hcmdpbjowIj4nK2VzYyhiLm5hbWUpKyc8L2gzPjxzcGFuIGNsYXNzPSJiYWRnZSAnKyhiLm9ubGluZT8nb24nOidvZmYnKSsnIj4nKyhiLm9ubGluZT8nZW4gbGlnbmUnOidob3JzIGxpZ25lJykrJzwvc3Bhbj48L2Rpdj4nOwogaCs9JzxkaXYgY2xhc3M9InN1YiI+Jytlc2MoYi50YWd8fCdqYW1haXMgY29ubmVjdGUnKSsnPC9kaXY+JzsKIGgrPSc8c3BhbiBjbGFzcz0iYmFkZ2UiPicrYi5ndWlsZHMrJyBzZXJ2ZXVyJysoYi5ndWlsZHM+MT8ncyc6JycpKyc8L3NwYW4+PHNwYW4gY2xhc3M9ImJhZGdlIj5wbGFuICcrKGIucGxhbj09PSdwcmVtaXVtJz8ncHJlbWl1bSc6J2dyYXR1aXQnKSsnPC9zcGFuPjxzcGFuIGNsYXNzPSJiYWRnZSI+cHJlZml4ZSAnK2VzYyhiLnByZWZpeCkrJzwvc3Bhbj48c3BhbiBjbGFzcz0iYmFkZ2UiPicrZm10VXAoYi51cHRpbWVTZWMpKyc8L3NwYW4+JzsKIGlmKGIuZHVwbGljYXRlKXtoKz0nPHNwYW4gY2xhc3M9ImJhZGdlIG9mZiI+ZG91YmxvbiBkZSB0b2tlbjwvc3Bhbj4nfQogaCs9JzxkaXYgY2xhc3M9InN1YiBtb25vIj4nK2VzYyhiLmxpY2VuY2V8fCdsaWNlbmNlIGVuIGF0dGVudGUnKSsnPC9kaXY+JzsKIGgrPSc8ZGl2IGNsYXNzPSJzdWIiPicrKGIuZ3VpbGRMaXN0JiZiLmd1aWxkTGlzdC5sZW5ndGg/ZXNjKGIuZ3VpbGRMaXN0LmpvaW4oJywgJykpOidhdWN1biBzZXJ2ZXVyJykrJzwvZGl2Pic7CiBoKz0nPGRpdiBjbGFzcz0icm93Ij48YSBjbGFzcz0iYnRuIiBocmVmPSIvYm90LycrZXNjKGIuaWQpKyciPk91dnJpciBsYSBmaWNoZTwvYT4nOwogaWYoYi5vbmxpbmUpe2grPSc8YnV0dG9uIG9uY2xpY2s9ImFjdChcJycrYi5pZCsnXCcsXCdzdG9wXCcpIj5BcnJldGVyPC9idXR0b24+PGJ1dHRvbiBvbmNsaWNrPSJhY3QoXCcnK2IuaWQrJ1wnLFwncmVzdGFydFwnKSI+UmVkZW1hcnJlcjwvYnV0dG9uPid9CiBlbHNlIGlmKCFiLmR1cGxpY2F0ZSl7aCs9JzxidXR0b24gY2xhc3M9InByaW1hcnkiIG9uY2xpY2s9ImFjdChcJycrYi5pZCsnXCcsXCdzdGFydFwnKSI+RGVtYXJyZXI8L2J1dHRvbj4nfQogaWYoYi5pbnZpdGUpe2grPSc8YSBjbGFzcz0iYnRuIiBocmVmPSInK2VzYyhiLmludml0ZSkrJyIgdGFyZ2V0PSJfYmxhbmsiIHJlbD0ibm9vcGVuZXIiPkludml0ZXI8L2E+J30KIGgrPSc8L2Rpdj48L2Rpdj4nO3JldHVybiBofQpmdW5jdGlvbiB2aWV3Qm90cygpewogdmFyIGg9JzxoMj5Cb3RzPC9oMj48ZGl2IGNsYXNzPSJncmlkIj4nKyhzdC5ib3RzLmxlbmd0aD9zdC5ib3RzLm1hcChjYXJkKS5qb2luKCcnKTonPGRpdiBjbGFzcz0iY2FyZCI+PGRpdiBjbGFzcz0ic3ViIj5BdWN1biBib3QuIEFqb3V0ZSBsZSBwcmVtaWVyIGNpLWRlc3NvdXMuPC9kaXY+PC9kaXY+JykrJzwvZGl2Pic7CiBoKz0nPGgyPkFqb3V0ZXIgdW4gYm90PC9oMj48ZGl2IGNsYXNzPSJjYXJkIj48Zm9ybSBjbGFzcz0iYWRkIiBvbnN1Ym1pdD0icmV0dXJuIGFkZEJvdCh0aGlzKSI+PGlucHV0IG5hbWU9Im5hbWUiIHBsYWNlaG9sZGVyPSJOb20gZHUgYm90IiByZXF1aXJlZD48aW5wdXQgbmFtZT0idG9rZW4iIHBsYWNlaG9sZGVyPSJUb2tlbiBEaXNjb3JkIiByZXF1aXJlZCBhdXRvY29tcGxldGU9Im9mZiI+PGJ1dHRvbiBjbGFzcz0icHJpbWFyeSI+QWpvdXRlciBldCBkZW1hcnJlcjwvYnV0dG9uPjwvZm9ybT48cCBjbGFzcz0ic3ViIj5MZSB0b2tlbiBlc3QgY2hpZmZyZSBlbiBiYXNlIChBRVMtMjU2LUdDTSkgZXQgbiBlc3QgamFtYWlzIHJlbnZveWUgYXUgbmF2aWdhdGV1ci4gVW4gbWVtZSBib3QgRGlzY29yZCBuZSBkb2l0IGV0cmUgYWpvdXRlIHF1IHVuZSBmb2lzLjwvcD48L2Rpdj4nOwogcmV0dXJuIGh9CmZ1bmN0aW9uIG9wZW5TZXR1cChib3RJZCxnaWQpewogYXBpKCcvYXBpL2JvdHMvJytib3RJZCsnL2d1aWxkcy8nK2dpZCsnL2NoYW5uZWxzJykudGhlbihmdW5jdGlvbihyKXsKICB2YXIgb3B0cz1mdW5jdGlvbihzZWwpe3JldHVybiAnPG9wdGlvbiB2YWx1ZT0iIj5hdWN1bjwvb3B0aW9uPicrci5jaGFubmVscy5tYXAoZnVuY3Rpb24oYyl7cmV0dXJuICc8b3B0aW9uIHZhbHVlPSInK2MuaWQrJyInKyhzZWw9PT1jLmlkPycgc2VsZWN0ZWQnOicnKSsnPiMnK2VzYyhjLm5hbWUpKyc8L29wdGlvbj4nfSkuam9pbignJyl9OwogIHZhciBnPShvdiYmb3YuZ3VpbGRzfHxbXSkuZmlsdGVyKGZ1bmN0aW9uKHgpe3JldHVybiB4LmlkPT09Z2lkfSlbMF18fHt9OwogIHZhciBoPSc8aDM+Q29uZmlndXJlciAnK2VzYyhnLm5hbWV8fCdsZSBzZXJ2ZXVyJykrJzwvaDM+JzsKICBoKz0nPGRpdiBjbGFzcz0ia3YiPjxzcGFuPlByZWZpeGU8L3NwYW4+PHNwYW4+PGlucHV0IGlkPSJmX3ByZWZpeCIgbWF4bGVuZ3RoPSIzIiBzdHlsZT0id2lkdGg6NzBweCIgdmFsdWU9IicrZXNjKGcucHJlZml4fHwnIScpKyciPjwvc3Bhbj4nOwogIGgrPSc8c3Bhbj5TYWxvbiBhY2N1ZWlsPC9zcGFuPjxzcGFuPjxzZWxlY3QgaWQ9ImZfd2VsY29tZSI+JytvcHRzKGcud2VsY29tZUNoYW5uZWxJZCkrJzwvc2VsZWN0Pjwvc3Bhbj4nOwogIGgrPSc8c3Bhbj5TYWxvbiBsb2dzPC9zcGFuPjxzcGFuPjxzZWxlY3QgaWQ9ImZfbG9ncyI+JytvcHRzKGcubG9nQ2hhbm5lbElkKSsnPC9zZWxlY3Q+PC9zcGFuPjwvZGl2Pic7CiAgaCs9JzxkaXYgY2xhc3M9InJvdyI+PGJ1dHRvbiBjbGFzcz0icHJpbWFyeSIgb25jbGljaz0ic2F2ZVNldHVwKFwnJytib3RJZCsnXCcsXCcnK2dpZCsnXCcpIj5FbnJlZ2lzdHJlcjwvYnV0dG9uPjwvZGl2Pic7CiAgdmFyIGQ9ZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2dpbmZvJyk7aWYoZClkLmlubmVySFRNTD1oOwogfSkuY2F0Y2goZnVuY3Rpb24oZSl7dG9hc3QoZS5tZXNzYWdlKX0pfQpmdW5jdGlvbiBzYXZlU2V0dXAoYm90SWQsZ2lkKXsKIHZhciBwPWRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdmX3ByZWZpeCcpLHc9ZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2Zfd2VsY29tZScpLGw9ZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2ZfbG9ncycpOwogcG9zdCgnL2FwaS9ib3RzLycrYm90SWQrJy9ndWlsZHMvJytnaWQrJy9zZXR0aW5ncycse3ByZWZpeDpwP3AudmFsdWU6Jycsd2VsY29tZUNoYW5uZWxJZDp3P3cudmFsdWU6JycsbG9nQ2hhbm5lbElkOmw/bC52YWx1ZTonJyxvbmJvYXJkZWQ6dHJ1ZX0pLnRoZW4oZnVuY3Rpb24oKXt0b2FzdCgnUmVnbGFnZXMgZW5yZWdpc3RyZXMnKTtyZWZyZXNoKCl9KS5jYXRjaChmdW5jdGlvbihlKXt0b2FzdChlLm1lc3NhZ2UpfSl9CmZ1bmN0aW9uIHZpZXdHdWlsZHMoKXsKIHZhciBnPShvdiYmb3YuZ3VpbGRzKXx8W107CiB2YXIgaD0nPGgyPlNlcnZldXJzPC9oMj48ZGl2IGNsYXNzPSJjYXJkIj4nOwogaCs9Zy5sZW5ndGg/Jzx0YWJsZT48dHI+PHRoPlNlcnZldXI8L3RoPjx0aD5Cb3Q8L3RoPjx0aD5QcmVmaXhlPC90aD48dGg+RXRhdDwvdGg+PHRoPjwvdGg+PC90cj4nK2cubWFwKGZ1bmN0aW9uKHgpewogIHJldHVybiAnPHRyPjx0ZD4nK2VzYyh4Lm5hbWUpKyc8ZGl2IGNsYXNzPSJzdWIgbW9ubyI+Jytlc2MoeC5pZCkrJzwvZGl2PjwvdGQ+PHRkPicrZXNjKHguYm90TmFtZSkrJzwvdGQ+PHRkIGNsYXNzPSJtb25vIj4nK2VzYyh4LnByZWZpeCkrJzwvdGQ+PHRkPicrKCh4Lm1pc3NpbmcmJngubWlzc2luZy5sZW5ndGgpPyc8c3BhbiBjbGFzcz1cImJhZGdlIG9mZlwiPicrZXNjKHgubWlzc2luZy5qb2luKCcsICcpKSsnPC9zcGFuPic6JzxzcGFuIGNsYXNzPVwiYmFkZ2Ugb25cIj5jb21wbGV0PC9zcGFuPicpKyc8L3RkPjx0ZD48YnV0dG9uIG9uY2xpY2s9InNhdmVQcmVmaXgoXCcnK3guYm90SWQrJ1wnLFwnJyt4LmlkKydcJykiPlAuPC9idXR0b24+IDxidXR0b24gb25jbGljaz0icmVtaW5kKFwnJyt4LmJvdElkKydcJyxcJycreC5pZCsnXCcpIj5SYXBwZWxlcjwvYnV0dG9uPjwvdGQ+PC90cj4nfSkuam9pbignJykrJzwvdGFibGU+JzonPGRpdiBjbGFzcz0ic3ViIj5BdWN1biBzZXJ2ZXVyIGVucmVnaXN0cmUgcG91ciBsZSBtb21lbnQuPC9kaXY+JzsKIGgrPSc8L2Rpdj48ZGl2IGNsYXNzPSJjYXJkIiBpZD0iZ2luZm8iPjwvZGl2PjxwIGNsYXNzPSJzdWIiPkxlIGJvdXRvbiBSYXBwZWxlciBlbnZvaWUgdW4gbWVzc2FnZSBwcml2ZSBhdSBwcm9wcmlldGFpcmUgZHUgc2VydmV1ciBwb3VyIHF1IGlsIGNob2lzaXNzZSBzb24gcHJlZml4ZS48L3A+JzsKIHJldHVybiBofQpmdW5jdGlvbiB2aWV3TGljZW5jZXMoKXsKIHZhciBoPSc8aDI+TGljZW5jZXM8L2gyPjxkaXYgY2xhc3M9ImNhcmQiPjx0YWJsZT48dHI+PHRoPkJvdDwvdGg+PHRoPkNsZTwvdGg+PHRoPlBsYW48L3RoPjx0aD48L3RoPjwvdHI+JzsKIGgrPXN0LmJvdHMubWFwKGZ1bmN0aW9uKGIpe3JldHVybiAnPHRyPjx0ZD4nK2VzYyhiLm5hbWUpKyc8L3RkPjx0ZCBjbGFzcz0ibW9ubyI+Jytlc2MoYi5saWNlbmNlfHwnLScpKyc8L3RkPjx0ZD4nKyhiLnBsYW49PT0ncHJlbWl1bSc/J3ByZW1pdW0nOidncmF0dWl0JykrJzwvdGQ+PHRkPicrKGIucGxhbj09PSdwcmVtaXVtJz8nPGJ1dHRvbiBvbmNsaWNrPSJzZXRQbGFuKFwnJytiLmlkKydcJyxcJ2ZyZWVcJykiPlJlcGFzc2VyIGdyYXR1aXQ8L2J1dHRvbj4nOic8YnV0dG9uIG9uY2xpY2s9InNldFBsYW4oXCcnK2IuaWQrJ1wnLFwncHJlbWl1bVwnKSI+UGFzc2VyIHByZW1pdW08L2J1dHRvbj4nKSsnPC90ZD48L3RyPid9KS5qb2luKCcnKTsKIGgrPSc8L3RhYmxlPjwvZGl2PjxwIGNsYXNzPSJzdWIiPkNoYXF1ZSBib3QgcmVjb2l0IHVuZSBjbGUgdW5pcXVlIGEgc2EgY3JlYXRpb24sIGFjdGl2ZWUgYXV0b21hdGlxdWVtZW50IHF1YW5kIGlsIHJlam9pbnQgdW4gc2VydmV1ci4gTGUgcGxhbiBncmF0dWl0IHJlc3RlcmEgbGltaXRlIGVuIG5vbWJyZSBkZSBzZXJ2ZXVycy48L3A+JzsKIHJldHVybiBofQpmdW5jdGlvbiB2aWV3Sm91cm5hbCgpewogdmFyIGU9KHN0LmV2ZW50c3x8W10pLm1hcChmdW5jdGlvbih4KXtyZXR1cm4gbmV3IERhdGUoeC5hdCkudG9Mb2NhbGVTdHJpbmcoKSsnICAgJyt4LnRleHR9KS5qb2luKCdcbicpOwogcmV0dXJuICc8aDI+Sm91cm5hbDwvaDI+PHByZT4nK2VzYyhlfHwncmllbiBwb3VyIGxlIG1vbWVudCcpKyc8L3ByZT4nfQpmdW5jdGlvbiB2aWV3RGVwbG95KCl7CiB2YXIgaD0nPGgyPkRlcGxvaWVtZW50PC9oMj48ZGl2IGNsYXNzPSJncmlkIj4nOwogaCs9JzxkaXYgY2xhc3M9ImNhcmQiPjxoMz5WZXJzaW9uIGVuIGxpZ25lPC9oMz48ZGl2IGNsYXNzPSJrdiI+PHNwYW4+Qm90czwvc3Bhbj48c3Bhbj4nK3N0LnRvdGFsKyc8L3NwYW4+PHNwYW4+RW4gbGlnbmU8L3NwYW4+PHNwYW4+JytzdC5vbmxpbmUrJzwvc3Bhbj48c3Bhbj5WZXJzaW9uPC9zcGFuPjxzcGFuPicrKG92P2VzYyhvdi52ZXJzaW9uKTonLScpKyc8L3NwYW4+PHNwYW4+RGVtYXJyZSBkZXB1aXM8L3NwYW4+PHNwYW4+Jysob3Y/Zm10VXAob3YudXB0aW1lU2VjKTonLScpKyc8L3NwYW4+PC9kaXY+PGRpdiBjbGFzcz0icm93Ij48YnV0dG9uIGNsYXNzPSJwcmltYXJ5IiBvbmNsaWNrPSJkZXBsb3lOb3coKSI+RGVwbG95ZXIgbGEgZGVybmllcmUgdmVyc2lvbjwvYnV0dG9uPjwvZGl2PjxwIGNsYXNzPSJzdWIiPkxlIGJvdXRvbiBkZW1hbmRlIHVuIHJlZGVwbG9pZW1lbnQgYSBSZW5kZXIuIElsIGZhdXQgREVQTE9ZX0hPT0tfVVJMIGRhbnMgbGVzIHZhcmlhYmxlcyBkdSBzZXJ2aWNlLjwvcD48L2Rpdj4nOwogaCs9JzxkaXYgY2xhc3M9ImNhcmQiPjxoMz5Db25zZWlsIGdyYXR1aWNpZWw8L2gzPjxwIGNsYXNzPSJzdWIiPlN1ciBsZSBwbGFuIGdyYXR1aXQsIFJlbmRlciBlbmRvcnQgbGUgc2VydmljZSBhcHJlcyAxNSBtaW51dGVzIHNhbnMgdHJhZmljLiBMZXMgcGluZ3MgYXV0b21hdGlxdWVzIGxlIGdhcmRlbnQgZXZlaWxsZSwgbWFpcyB1biB2cmFpIDI0LzcgZGVtYW5kZSBsZSBwbGFuIFN0YXJ0ZXIgYSA3IGRvbGxhcnMgcGFyIG1vaXMuPC9wPjwvZGl2PjwvZGl2Pic7CiByZXR1cm4gaH0KZnVuY3Rpb24gdmlld1NldHRpbmdzKCl7CiB2YXIgaD0nPGgyPlJlZ2xhZ2VzPC9oMj48ZGl2IGNsYXNzPSJjYXJkIj48aDM+U2VjdXJpdGU8L2gzPjx1bCBjbGFzcz0ic3ViIiBzdHlsZT0icGFkZGluZy1sZWZ0OjE4cHg7bGluZS1oZWlnaHQ6MS45Ij48bGk+TGVzIHRva2VucyBEaXNjb3JkIHNvbnQgY2hpZmZyZXMgZW4gYmFzZSBldCBuZSBzb3J0ZW50IGphbWFpcyBkdSBzZXJ2ZXVyLjwvbGk+PGxpPkxhIHNlc3Npb24gZHUgcGFubmVhdSBlc3QgdW4gY29va2llIHNpZ25lLCB2YWxhYmxlIDcgam91cnMuPC9saT48bGk+OCB0ZW50YXRpdmVzIGRlIGNvbm5leGlvbiByYXRlZXMgYmxvcXVlbnQgbCBhZHJlc3NlIDE1IG1pbnV0ZXMuPC9saT48L3VsPjwvZGl2Pic7CiBoKz0nPGRpdiBjbGFzcz0iY2FyZCI+PGgzPlZhcmlhYmxlcyBhdHRlbmR1ZXMgZGFucyBSZW5kZXI8L2gzPjxkaXYgY2xhc3M9InN1YiBtb25vIj5EQVRBQkFTRV9VUkwsIEFETUlOX1RPS0VOLCBCT1RfRU5DUllQVElPTl9LRVksIE1PRFVMRVNfRElSLCBMT0dfTEVWRUwsIERFUExPWV9IT09LX1VSTDwvZGl2PjwvZGl2Pic7CiByZXR1cm4gaH0KZnVuY3Rpb24gcmVuZGVyKCl7CiB2YXIgYXBwPWRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdhcHAnKTtpZighYXBwKXJldHVybjsKIHZhciBib2R5PXRhYj09PSdzZXJ2ZXVycyc/dmlld0d1aWxkcygpOnRhYj09PSdsaWNlbmNlcyc/dmlld0xpY2VuY2VzKCk6dGFiPT09J2pvdXJuYWwnP3ZpZXdKb3VybmFsKCk6dGFiPT09J2RlcGxvaWVtZW50Jz92aWV3RGVwbG95KCk6dGFiPT09J3JlZ2xhZ2VzJz92aWV3U2V0dGluZ3MoKTp2aWV3Qm90cygpOwogYXBwLmlubmVySFRNTD1oZWFkZXIoKSsnPG1haW4+Jytib2R5Kyc8L21haW4+J30KZnVuY3Rpb24gcmVmcmVzaCgpe2lmKGxvY2F0aW9uLnBhdGhuYW1lLmluZGV4T2YoJy9ib3QvJyk9PT0wKXJldHVybiBsb2FkQm90KCk7CiBQcm9taXNlLmFsbChbYXBpKCcvYXBpL3N0YXRlJyksYXBpKCcvYXBpL292ZXJ2aWV3JyldKS50aGVuKGZ1bmN0aW9uKHIpe3N0PXJbMF07b3Y9clsxXTtyZW5kZXIoKX0pLmNhdGNoKGZ1bmN0aW9uKCl7fSl9CmZ1bmN0aW9uIGxvYWRCb3QoKXsKIHZhciBpZD1sb2NhdGlvbi5wYXRobmFtZS5zcGxpdCgnLycpWzJdOwogYXBpKCcvYXBpL2JvdHMvJytpZCkudGhlbihmdW5jdGlvbihkKXsKICB2YXIgYj1kLmJvdDsKICB2YXIgaD0nPGhlYWRlcj48aDE+PGEgaHJlZj0iLyI+Tm9taXRlPC9hPjwvaDE+PHNwYW4gY2xhc3M9InBpbGwnKyhiLm9ubGluZT8nIG9uJzonJykrJyI+JysoYi5vbmxpbmU/J2VuIGxpZ25lJzonaG9ycyBsaWduZScpKyc8L3NwYW4+PHNwYW4gY2xhc3M9InNwIj48L3NwYW4+PGJ1dHRvbiBvbmNsaWNrPSJsb2dvdXQoKSI+UXVpdHRlcjwvYnV0dG9uPjwvaGVhZGVyPjxkaXYgaWQ9InRvYXN0IiBjbGFzcz0idG9hc3QiPjwvZGl2Pic7CiAgaCs9JzxtYWluPjxwPjxhIGNsYXNzPSJidG4iIGhyZWY9Ii8iPlJldG91ciBhdXggYm90czwvYT48L3A+PGgyPicrZXNjKGIubmFtZSkrJzwvaDI+PGRpdiBjbGFzcz0iZ3JpZCI+JzsKICBoKz0nPGRpdiBjbGFzcz0iY2FyZCI+PGgzPkV0YXQ8L2gzPjxkaXYgY2xhc3M9InN1YiI+Jytlc2MoYi50YWd8fCdqYW1haXMgY29ubmVjdGUnKSsnPC9kaXY+PGRpdiBjbGFzcz0ia3YiPjxzcGFuPklkZW50aWZpYW50PC9zcGFuPjxzcGFuIGNsYXNzPSJtb25vIj4nK2VzYyhiLmlkKSsnPC9zcGFuPjxzcGFuPlNlcnZldXJzPC9zcGFuPjxzcGFuPicrYi5ndWlsZHMrJzwvc3Bhbj48c3Bhbj5FbiBsaWduZSBkZXB1aXM8L3NwYW4+PHNwYW4+JytmbXRVcChiLnVwdGltZVNlYykrJzwvc3Bhbj48c3Bhbj5WZXJzaW9uPC9zcGFuPjxzcGFuPicrZXNjKGIudmVyc2lvbikrJzwvc3Bhbj48L2Rpdj48ZGl2IGNsYXNzPSJyb3ciPic7CiAgaWYoYi5vbmxpbmUpe2grPSc8YnV0dG9uIG9uY2xpY2s9ImFjdChcJycrYi5pZCsnXCcsXCdzdG9wXCcpIj5BcnJldGVyPC9idXR0b24+PGJ1dHRvbiBvbmNsaWNrPSJhY3QoXCcnK2IuaWQrJ1wnLFwncmVzdGFydFwnKSI+UmVkZW1hcnJlcjwvYnV0dG9uPid9ZWxzZXtoKz0nPGJ1dHRvbiBjbGFzcz0icHJpbWFyeSIgb25jbGljaz0iYWN0KFwnJytiLmlkKydcJyxcJ3N0YXJ0XCcpIj5EZW1hcnJlcjwvYnV0dG9uPid9CiAgaWYoYi5pbnZpdGUpe2grPSc8YSBjbGFzcz0iYnRuIiBocmVmPSInK2VzYyhiLmludml0ZSkrJyIgdGFyZ2V0PSJfYmxhbmsiIHJlbD0ibm9vcGVuZXIiPkludml0ZXI8L2E+J30KICBoKz0nPC9kaXY+PGRpdiBjbGFzcz0icm93Ij48YnV0dG9uIG9uY2xpY2s9InJlbmFtZUJvdChcJycrYi5pZCsnXCcpIj5SZW5vbW1lcjwvYnV0dG9uPjxidXR0b24gb25jbGljaz0icm90YXRlVG9rZW4oXCcnK2IuaWQrJ1wnKSI+Tm91dmVhdSB0b2tlbjwvYnV0dG9uPjxidXR0b24gY2xhc3M9ImRhbmdlciIgb25jbGljaz0iZGVsQm90KFwnJytiLmlkKydcJyxcJycrZXNjKGIubmFtZSkucmVwbGFjZSgvJy9nLCcnKSsnXCcpIj5TdXBwcmltZXI8L2J1dHRvbj48L2Rpdj48L2Rpdj4nOwogIGgrPSc8ZGl2IGNsYXNzPSJjYXJkIj48aDM+TGljZW5jZTwvaDM+PGRpdiBjbGFzcz0ibW9ubyIgc3R5bGU9ImZvbnQtc2l6ZToxNXB4O21hcmdpbjo2cHggMCI+Jytlc2MoYi5saWNlbmNlfHwnZW4gYXR0ZW50ZScpKyc8L2Rpdj48ZGl2IGNsYXNzPSJzdWIiPlBsYW4gJysoYi5wbGFuPT09J3ByZW1pdW0nPydwcmVtaXVtJzonZ3JhdHVpdCcpKyc8L2Rpdj48ZGl2IGNsYXNzPSJyb3ciPjxidXR0b24gb25jbGljaz0iY29weVRleHQoXCcnK2VzYyhiLmxpY2VuY2V8fCcnKSsnXCcpIj5Db3BpZXI8L2J1dHRvbj4nKyhiLnBsYW49PT0ncHJlbWl1bSc/JzxidXR0b24gb25jbGljaz0ic2V0UGxhbihcJycrYi5pZCsnXCcsXCdmcmVlXCcpIj5SZXBhc3NlciBncmF0dWl0PC9idXR0b24+JzonPGJ1dHRvbiBvbmNsaWNrPSJzZXRQbGFuKFwnJytiLmlkKydcJyxcJ3ByZW1pdW1cJykiPlBhc3NlciBwcmVtaXVtPC9idXR0b24+JykrJzwvZGl2PjwvZGl2Pic7CiAgaCs9JzxkaXYgY2xhc3M9ImNhcmQiPjxoMz5QcmVmaXhlPC9oMz48ZGl2IGNsYXNzPSJzdWIiPlBhciBkZWZhdXQgOiA8Yj4nK2VzYyhiLnByZWZpeCkrJzwvYj4uIENoYXF1ZSBzZXJ2ZXVyIGEgbGUgc2llbiwgY2hvaXNpIGEgbCBhY3RpdmF0aW9uLjwvZGl2PjwvZGl2PjwvZGl2Pic7CiAgaCs9JzxoMj5Nb2R1bGVzPC9oMj48ZGl2IGNsYXNzPSJjYXJkIj4nKyhkLm1vZHVsZXN8fFtdKS5tYXAoZnVuY3Rpb24obSl7cmV0dXJuICc8ZGl2IGNsYXNzPSJzdyI+PGRpdj48ZGl2PicrZXNjKG0ubGFiZWwpKycgPHNwYW4gY2xhc3M9ImJhZGdlIj4nK20uY291bnQrJyBjb21tYW5kZXM8L3NwYW4+PC9kaXY+PGRpdiBjbGFzcz0ic3ViIj4nK2VzYyhtLmRlc2MpKyc8L2Rpdj48L2Rpdj48ZGl2IGNsYXNzPSJ0b2cnKyhtLmVuYWJsZWQ/JyBvbic6JycpKyciIG9uY2xpY2s9InNldE1vZChcJycrYi5pZCsnXCcsXCcnK20ubmFtZSsnXCcsJysobS5lbmFibGVkPydmYWxzZSc6J3RydWUnKSsnKSI+PGI+PC9iPjwvZGl2PjwvZGl2Pid9KS5qb2luKCcnKSsnPC9kaXY+JzsKICBoKz0nPGgyPlNlcnZldXJzPC9oMj48ZGl2IGNsYXNzPSJjYXJkIj4nOwogIGgrPWQuZ3VpbGRzJiZkLmd1aWxkcy5sZW5ndGg/Jzx0YWJsZT48dHI+PHRoPlNlcnZldXI8L3RoPjx0aD5JZGVudGlmaWFudDwvdGg+PHRoPlByZWZpeGU8L3RoPjx0aD48L3RoPjwvdHI+JytkLmd1aWxkcy5tYXAoZnVuY3Rpb24oZyl7cmV0dXJuICc8dHI+PHRkPicrZXNjKGcubmFtZSkrJzwvdGQ+PHRkIGNsYXNzPSJtb25vIj4nK2VzYyhnLmlkKSsnPC90ZD48dGQgY2xhc3M9Im1vbm8iPicrZXNjKGcucHJlZml4KSsnPC90ZD48dGQ+PGJ1dHRvbiBvbmNsaWNrPSJzYXZlUHJlZml4KFwnJytiLmlkKydcJyxcJycrZy5pZCsnXCcpIj5DaGFuZ2VyPC9idXR0b24+IDxidXR0b24gb25jbGljaz0icmVtaW5kKFwnJytiLmlkKydcJyxcJycrZy5pZCsnXCcpIj5SYXBwZWxlcjwvYnV0dG9uPjwvdGQ+PC90cj4nfSkuam9pbignJykrJzwvdGFibGU+JzonPGRpdiBjbGFzcz0ic3ViIj5BdWN1biBzZXJ2ZXVyLiBVdGlsaXNlIEludml0ZXIuPC9kaXY+JzsKICBoKz0nPC9kaXY+PGgyPkpvdXJuYWw8L2gyPjxwcmU+Jytlc2MoKGQuZXZlbnRzfHxbXSkubWFwKGZ1bmN0aW9uKGUpe3JldHVybiBuZXcgRGF0ZShlLmF0KS50b0xvY2FsZVRpbWVTdHJpbmcoKSsnICAnK2UudGV4dH0pLmpvaW4oJ1xuJyl8fCdyaWVuIHBvdXIgbGUgbW9tZW50JykrJzwvcHJlPjwvbWFpbj4nOwogIGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdhcHAnKS5pbm5lckhUTUw9aDtkb2N1bWVudC50aXRsZT0nTm9taXRlIC0gJytiLm5hbWU7CiB9KS5jYXRjaChmdW5jdGlvbihlKXtkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnYXBwJykuaW5uZXJIVE1MPSc8bWFpbj48ZGl2IGNsYXNzPSJjYXJkIj48ZGl2IGNsYXNzPSJzdWIiPicrZXNjKGUubWVzc2FnZSkrJzwvZGl2PjwvZGl2PjwvbWFpbj4nfSl9CmZ1bmN0aW9uIHJvdXRlKCl7dGFiPShsb2NhdGlvbi5oYXNofHwnI2JvdHMnKS5zbGljZSgxKXx8J2JvdHMnO3JlbmRlcigpfQpkb2N1bWVudC5hZGRFdmVudExpc3RlbmVyKCdET01Db250ZW50TG9hZGVkJyxmdW5jdGlvbigpewogaWYobG9jYXRpb24ucGF0aG5hbWUuaW5kZXhPZignL2JvdC8nKT09PTApe2xvYWRCb3QoKTtzZXRJbnRlcnZhbChsb2FkQm90LDgwMDApO3JldHVybn0KIHJvdXRlKCk7d2luZG93LmFkZEV2ZW50TGlzdGVuZXIoJ2hhc2hjaGFuZ2UnLHJvdXRlKTsKIGFwaSgnL2FwaS9zdGF0ZScpLnRoZW4oZnVuY3Rpb24ocyl7c3Q9cztyZW5kZXIoKX0pLmNhdGNoKGZ1bmN0aW9uKCl7fSk7CiBzZXRJbnRlcnZhbChmdW5jdGlvbigpe2FwaSgnL2FwaS9zdGF0ZScpLnRoZW4oZnVuY3Rpb24ocyl7c3Q9cztpZih0YWIhPT0nYm90cyd8fHRydWUpcmVuZGVyKCl9KS5jYXRjaChmdW5jdGlvbigpe30pfSw4MDAwKTsKIHNldEludGVydmFsKGZ1bmN0aW9uKCl7YXBpKCcvYXBpL292ZXJ2aWV3JykudGhlbihmdW5jdGlvbihvKXtvdj1vO2lmKHRhYj09PSdzZXJ2ZXVycyd8fHRhYj09PSdkZXBsb2llbWVudCcpcmVuZGVyKCl9KS5jYXRjaChmdW5jdGlvbigpe30pfSwxNTAwMCl9KQ==', 'base64').toString('utf8');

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
