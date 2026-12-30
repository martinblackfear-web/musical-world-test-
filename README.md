# Musical World — wersja testowa pod Render

Minimalny test czatu do czasu aktywacji serv00. Node.js, zero zewnętrznych zależności.

## Co działa
- Czat gości + rejestracja/logowanie (hasła hashowane scrypt + sól, min. 8 znaków, nick unikalny i stały, nicki zarezerwowane zablokowane)
- 3 pokoje: Ogólny czat, Prompty, Relax
- Lista online (heartbeat przez odświeżanie co 2,5 s)
- Proste PW (tylko zarejestrowani; kliknij nick na liście online)
- Bot Nutek regułowy — odpowiada tylko po wywołaniu `@Nutek`
- Radio HOID player w górnym pasku (stream MP3, bez autoplay)
- Regulamin: akceptacja obowiązkowa przy wejściu/rejestracji/logowaniu, zero erotyki, filtr przekleństw (***), goście bez linków
- Czarno-czerwony układ chat-first, działa na telefonie
- Wiadomości czatu trzymane 24 h

## Ważne ograniczenia Render free
- **Dysk efemeryczny**: dane zapisują się do `data.json`, ale przy restarcie/redeployu Render je kasuje. Konta i wiadomości z testów NIE przeniosą się na serv00.
- **Usypianie**: po ~15 min bez ruchu usługa śpi; pierwsze wejście budzi ją ok. minutę.
- Sesje trzymane w pamięci — restart wylogowuje wszystkich.

## Deploy na Render (ręcznie, konto zakłada Marcin)
1. Wrzuć ten katalog do repozytorium GitHub (np. prywatne `musical-world-test`).
2. Na render.com: New → Web Service → połącz repo.
3. Runtime: Node, Build Command: puste, Start Command: `node server.js`, plan Free.
   Albo: New → Blueprint i wskaż repo — użyje `render.yaml`.
4. Po deployu Render poda adres `https://musical-world-test.onrender.com` (nazwa może się różnić).
5. Domena musicalworld.pl: na czas testów NIE podpinać — zostaje na otwarcie na własnym serwerze.

## Lokalnie
```
node server.js
# http://localhost:3000  (PORT można zmienić zmienną środowiskową)
```

## Czego brakuje vs pełna wersja (v43)
Sklep/Mgielne Monety/VIP, rangi i Panel Moderacji (ban/wyciszenie/IP), profile i utwory, Suno-linkowanie, znajomi/ignorowanie, emotikony/GIF-y/uploady, Pokój Promptów z limitami, sekcja Radia HOID z ramówką/prezenterami/dedykacjami/MP3, leveling/XP, powiadomienia, reset hasła, 2FA, CAPTCHA. To celowo tylko szkielet czatu do testów.
