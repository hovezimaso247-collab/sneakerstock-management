# Milda Stock Manager

Desktopová aplikace pro Windows na sklad, nákupy, prodeje a vratky sneakers a streetwearu.

**Verze 3.3** obsahuje:
- **Sklady:** hlavní, vlastní a externí, s provizí nebo pevnou částkou pro vlastníka, archivací a historií přesunů. Příjem zboží: kontrolované kusy se odklikávají a hned přesouvají do hlavního skladu.
- **Sklad zboží:** filtry, hledání a hromadné akce (sklad, stav zboží, zalistování, status, umístění, cena, smazání). U každého kusu jde označit, na kterých platformách je zalistovaný, a aplikace ukáže, kde ještě chybí. Automaticky dohledané obrázky se ukládají jen s bílým pozadím a obrázky s tmavým pozadím jde najít a odebrat. Obrázky bot se samy otočí špičkou doprava. Stav zboží jde kombinovat (Krabice bez víka, B-grade, Oranžová krabice, Refurbished). Produkty mají fotky, které aplikace umí sama dohledat podle SKU na StockX (i ze 360° obrázku) a jako záloha na GOAT.
- **Nákupy:** nákup rovnou vytvoří kusy ve vybraném skladu a můžeš k němu přiložit doklad a sledovací číslo zásilky.
- **Náklady:** krabice, pásky, papír, toner, poštovné a další výdaje s kategoriemi a doklady. Přehled ukazuje i zisk po nákladech.
- **Prodeje:** zisk a marže v Kč, prodeje v EUR s kurzem ČNB, prodeje mimo sklad, přehled vyplacení vlastníkům, štítky Zaplaceno / Nezaplaceno, kam šly peníze (Banka nebo osoba, i hromadně), fotky u prodeje, úplné smazání prodeje (i hromadně, i s vratkou), zaškrtávání odeslaných objednávek a sledovací čísla s odkazem na dopravce.
- **Vratky:** kroky Vratka nahlášena → Přijata prodejcem → Štítek odeslán → Produkt na cestě → Zboží doručeno → Zkontrolováno, sledovací číslo a kontrola zboží. Kus se sám vrátí do skladu, nebo se odepíše. Zisk se přepočítá a jsou k tomu i statistiky vratek.
- **Inzeráty:** po každém prodeji úkoly co stáhnout nebo znovu vystavit (stejný kus převezme inzeráty a vystaví se znovu tam, kde se prodal; poslední kus se stáhne odevšad), přihlášení k prodejním platformám přímo v aplikaci, načtení aktivních inzerátů z Hypeboost, PIKASTORE, NordicSneakers, PureKickz, Sellect a The Beast (kusy skladem se samy označí jako zalistované, podle SKU nebo názvu a velikosti) s přehledem nespárovaných inzerátů a kusů, které na platformě už nejsou. Záložka Chybí zalistovat ukazuje, co z hlavního skladu chybí na kterých platformách. API klíče platforem se ukládají zašifrovaně ve Windows. Nespárované inzeráty jde napárovat ručně (aplikace si párování pamatuje), zalistování jde označit jedním kliknutím, a úkoly po prodeji umí najít inzerát na platformě (s označeným tlačítkem pro smazání) nebo otevřít formulář nového inzerátu s napsaným SKU.
- **NordicSneakers přes Seller API** (klíč uložený zašifrovaně): načtení inzerátů včetně konsignace, nové objednávky se zapíšou jako prodej jedním kliknutím, vystavení (Margin scheme, s nejnižší nabídkou jako vodítkem), stažení inzerátu, kontrola SKU v katalogu a žádost o přidání SKU. Objednávky, které už jsou zapsané jako prodej (z importu nebo ručně), jde napárovat k existujícímu prodeji, i automaticky.
- **Vratky do skladu:** jedním kliknutím u vratky nebo hromadně; vratky z importu dostanou nový kus podle prodeje. Vratka se může vracet k dřívějším stavům (kus pak zase čeká na vratku).
- **Dopravní štítky:** štítky Zásilkovny přes její API (výdejní místo i na adresu, dobírka), PDF k tisku, sledovací číslo se zapíše k prodeji, zrušení zásilky. DPD čeká na přístup k API.
- **Objednávky:** soukromé objednávky mimo podnikání (stav, doručení do, sledovací číslo).
- **Investice:** ETF a krypto z nákupů a prodejů, ceny a historie z Yahoo Finance, hodnota a vloženo v čase v Kč. Detail investice s grafem ceny (1D až MAX), vstupní cenou, nákupy v grafu a pozicí; napojení na Trading 212 (stav účtu, všechny obchody, dividendy, pozice s průměrnou a aktuální cenou). Měsíční a dlouhodobé cíle investic s hlídáním plnění.
- **Cíle:** krátkodobé a dlouhodobé cíle s cílovou částkou v Kč nebo €, našetřeno, kolik měsíčně chybí, historie vkladů.
- **Zápisník:** poznámky jako v Apple Poznámkách – složky, připnuté poznámky, úkoly ☐/☑, hledání, automatické ukládání, nedávno smazané (30 dní).
- **SKU:** pro každou platformu seznam SKU, která platforma nemá v katalogu (aplikace je sama vyzkouší ve formuláři nového inzerátu, i když se otevírá tlačítkem v okénku), s označením „Požádáno“ a kopírováním seznamu pro obchod.
- **Statistiky:** tržby, zisk, marže, ROI (i po nákladech), počet kusů, průměrná cena a zisk, doba prodeje, vratky a náklady se srovnáním s předchozím obdobím; graf tržeb a zisku; rozpad podle platforem, značek, modelů, velikostí, stavu, skladů a toho, kam šly peníze; stáří skladu a nejdéle ležící kusy.
- **Kalendář:** připomínky s časem, barvou a poznámkou, upozornění ve Windows (i týden a den předem), kopírování na stejný den v dalších měsících, nevyřízené připomínky v Přehledu.
- **Katalog:** soukromá stránka se zbožím skladem pro zákazníky (fotka, název, SKU, velikosti, filtr velikostí a značek), zveřejnění na Cloudflare Pages jedním tlačítkem a automatická aktualizace, nebo uložení do složky. API token se ukládá jen zašifrovaný ve Windows.
- **Přehled, log aktivit a zálohy:** ruční zálohy a automatická záloha jednou denně.
- **Import z Excelu, CSV a Google Sheets:** inventář i historické prodeje, rozpoznání sloupců, € a Kč z formátu buňky, kurzy ČNB, dohledání nákupních cen z druhé tabulky, barvy řádků (zelená = vyplaceno, červená = nezaplaceno, oranžová = vratka), náhled chyb a duplicit a vrácení importu zpět.
- **Automatické aktualizace** přes GitHub Releases.

Připravujeme: export do Excelu a Google Sheets, statistiky po letech, inzeráty a cross-listing na platformy a katalog pro zákazníky.

Data jsou jen v počítači, v souboru `%APPDATA%\SneakerStock Management\data.db` (složka má původní název, aby se při přejmenování aplikace nic neztratilo). Při aktualizaci ani při odinstalaci se nemažou.

## Jednorázové nastavení GitHubu
1. V GitHub Desktop: *File → Add local repository* → složka `~/Downloads/sneakerstock-management` → *Publish repository*.
2. **Odškrtni „Keep this code private“.** Automatické aktualizace stahují instalačku z Releases a u soukromého repozitáře by se k ní aplikace nedostala. V kódu nejsou žádná hesla ani klíče.
3. Na GitHubu v záložce **Actions** se sestavení spustí samo. Za 5–10 minut je v **Releases** soubor `Milda-Stock-Manager-Setup-<verze>.exe`.

## Instalace u kamaráda (jen poprvé)
Pošli mu odkaz na `.exe` z Releases. Po dvojkliku se aplikace sama nainstaluje, vytvoří zástupce na ploše a spustí se. Windows může ukázat „Systém Windows ochránil váš počítač“. Stačí kliknout na **Další informace → Přesto spustit**.

Každou další verzi si aplikace stáhne sama a nabídne **Restartovat**. Před aktualizací se data automaticky zazálohují.

## Nová verze
Rozbal zip v Downloads a spusť:

```
rsync -a ~/Downloads/"sneakerstock-management N"/ ~/Downloads/sneakerstock-management/
```

Pak dej v GitHub Desktop **Commit** a **Push**. Každý zip má vyšší číslo verze v `package.json`, podle toho aplikace pozná, že má aktualizovat.

## Asistent Claude (3.1)
Tlačítko ✦ vpravo dole (nebo Ctrl+K) otevře chat s Claudem. Claude vidí do dat aplikace (sklad, prodeje, statistiky, vratky, inzeráty, kalendář, investice, cíle, zápisník), radí, jak co v aplikaci udělat, a na požádání přidá připomínku nebo poznámku. Nic jiného sám nemění.
Potřebuje vlastní API klíč z console.anthropic.com (platí se podle použití). Klíč se ukládá zašifrovaně ve Windows. Otázky a potřebná data se posílají ke zpracování společnosti Anthropic.

## Synchronizace mezi počítači (3.3)
Nastavení → Synchronizace: vyber složku ve OneDrive / Google Drive / Dropboxu. Každý počítač má svou databázi; po každé změně se kopie odešle do složky (do ~20 s) a druhý počítač ji načte (kontrola každou minutu, při startu a před ukončením). Fotky, přílohy a štítky se kopírují oběma směry. Změní-li se data na obou počítačích zároveň, aplikace se zeptá, která verze platí, a druhou uloží do záloh. API klíče, hesla a přihlášení k platformám se nepřenášejí.
