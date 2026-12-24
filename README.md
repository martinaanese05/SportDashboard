# Sport Dashboard

Dashboard personale di sonno, HRV, recupero e sport con i dati di Garmin Connect. Si aggiorna da sola ogni 2 ore, dalle 04 alle 22 UTC.

## Installazione

1. Crea un repository **pubblico** e vuoto, poi carica questi file (compresa la cartella nascosta `.github`).
2. **Settings → Pages → Source**: scegli **GitHub Actions**.
3. **Actions → Aggiorna dashboard → Run workflow**. Il sito parte con dati di esempio.
4. Per i dati veri: **Settings → Secrets and variables → Actions → New repository secret**, crea
   - `GARMIN_API_KEY`: la chiave API personale di Garmin Connect
   - `DASHBOARD_PASSWORD`: una password lunga, almeno quattro o cinque parole a caso
5. Lancia di nuovo il workflow. Lo storico completo può richiedere più giri, che partono da soli.

## Privacy

- Il sito e il repository sono pubblici, quindi i dati sono cifrati (AES-256) prima di essere salvati. Senza `DASHBOARD_PASSWORD` i dati veri non vengono pubblicati.
- Chiunque può scaricare i file cifrati e provare a indovinare la password: per questo deve essere lunga.
- Se cambi la password, al giro successivo lo storico viene riscaricato e cifrato di nuovo.
- Le mappe caricano lo sfondo da OpenStreetMap, che vede la zona visualizzata.

## Passare il repository a un'altra persona

1. **Settings → General → Danger Zone → Transfer**. Chi riceve ha un giorno per accettare dall'email.
2. Il nuovo proprietario controlla **Settings → Pages** (Source: GitHub Actions) e i due secret, poi lancia il workflow.
3. L'indirizzo del sito cambia: `https://NOME.github.io/sport-dashboard/`.
4. Chi ha ceduto il repository può restare come collaboratore: si toglie da **Settings → Collaborators**.

## Chiave Garmin scaduta

La chiave dura al massimo un anno. Quando scade, la dashboard mostra un avviso: elimina la vecchia chiave in Garmin Connect (Impostazioni → Chiave API personale), creane una nuova e aggiorna `GARMIN_API_KEY`.

## Per chi modifica il codice

- `site/` sito, `sync/` scaricamento e cifratura, `tools/` dati di esempio e prove.
- `pip install -r sync/requirements.txt garmin-fit-sdk`, poi `python tools/test_sync.py`.
- Fuso orario diverso da Europe/Rome: variabile `DASHBOARD_TZ` in Settings → Secrets and variables → Actions → Variables.
