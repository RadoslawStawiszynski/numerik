# Numerik — wizualizator metod numerycznych

**Interaktywna aplikacja w przeglądarce, która pokazuje, jak działają metody numeryczne: całkowanie (prostokąty, trapezy, Simpson) i szukanie miejsc zerowych (Newton, bisekcja, sieczne).** Wpisujesz własną funkcję, zmieniasz parametry i na wykresie widzisz, co dokładnie robi algorytm — także wtedy, gdy zawodzi.

> *English summary below.* · Interfejs: polski z przełącznikiem EN, motyw ciemny/jasny.

![Całkowanie numeryczne](docs/screenshots/integration-dark.png)

## Co to jest

Projekt portfolio, przebudowany z kodu pisanego na studiach (2023, Python: całkowanie trzema metodami z wykresami w `matplotlib` oraz miejsca zerowe metodą Newtona). Oryginał był skryptem konsolowym dla jednej funkcji; tutaj to samo zagadnienie jest rozwinięte w pełną aplikację z własnym parserem funkcji, wizualizacją krok po kroku i testami numeryki.

## Funkcje

**Całkowanie numeryczne**
- Metody: prostokąty lewe / prawe / środkowe, trapezy, Simpson.
- Dowolna funkcja $f(x)$, przedział (akceptuje m.in. `pi`, `2pi`, `pi/2`) i liczba podprzedziałów $n$.
- Wykres funkcji i kształtów przybliżenia (prostokąty, trapezy, parabole Simpsona), animacja wzrostu $n$.
- Wynik, **wartość odniesienia** (adaptacyjna kwadratura Gaussa–Kronroda G7K15, tolerancja względna $10^{-13}$), błąd bezwzględny i względny.
- Tabela porównawcza wszystkich metod dla bieżącego $n$.
- **Wykres log-log błędu względem $n$** dla wszystkich metod, z liniami wzorcowymi $n^{-1}, n^{-2}, n^{-4}$ i **zaobserwowanym rzędem zbieżności** (regresja liniowa na ogonie wykresu) obok teoretycznego.

**Miejsca zerowe**
- Metody: Newton (pochodna symboliczna z math.js lub numeryczna — różnica centralna), bisekcja, sieczne.
- Tryb **krok po kroku** (poprzedni / następny / odtwarzanie / suwak): styczne, sieczne i zawężające się przedziały na wykresie, opis każdego kroku, tabela iteracji z podświetlonym bieżącym wierszem, opcjonalny zoom na bieżący krok.
- **Porównanie zbieżności** trzech metod na jednym wykresie (błąd w skali logarytmicznej) z zaobserwowanym rzędem.
- **Przypadki awarii wyjaśnione w interfejsie:** pochodna równa zero, rozbieżność, cykl, brak zmiany znaku na przedziale, pozioma sieczna, funkcja nieokreślona, „pierwiastek” będący biegunem, pierwiastek wielokrotny (liniowa zbieżność Newtona).

**Ogólnie**
- Krótkie wyjaśnienia każdej metody z wzorami (KaTeX), gotowe przykłady funkcji (w tym osobliwości, nieciągłości, funkcja okresowa).
- **Stan w URL** (funkcja, parametry, metoda, krok, język) — link „Kopiuj link” odtwarza dokładnie ten sam widok.
- Bezpieczny parser (math.js, bez `eval`; lista dozwolonych funkcji, odrzucane przypisania, dostęp do właściwości, ciągi znaków i obiekty).
- Responsywny układ, nawigacja klawiaturą, etykiety i role ARIA, opisy wykresów, `prefers-reduced-motion`, kontrast tekstu ≥ 4,5:1 w obu motywach (policzony).

| | |
|---|---|
| ![Miejsca zerowe, Newton](docs/screenshots/roots-newton-dark.png) | ![Awaria: cykl](docs/screenshots/roots-failure-cycle.png) |
| ![Bisekcja](docs/screenshots/roots-bisection-dark.png) | ![Rząd zbieżności](docs/screenshots/integration-convergence.png) |
| ![Motyw jasny, EN](docs/screenshots/integration-light.png) | ![Mobile](docs/screenshots/mobile-light.png) |

## Metody i wzory

Przedział $[a,b]$ dzielimy na $n$ części, $h=\frac{b-a}{n}$, $x_i=a+ih$.

| Metoda | Wzór | Rząd | Błąd |
|---|---|---|---|
| Prostokąty lewe | $h\sum_{i=0}^{n-1} f(x_i)$ | 1 | $\le \frac{(b-a)^2}{2n}\max\lvert f'\rvert$ |
| Prostokąty prawe | $h\sum_{i=1}^{n} f(x_i)$ | 1 | j.w. |
| Prostokąty środkowe | $h\sum_{i=0}^{n-1} f\!\left(\frac{x_i+x_{i+1}}{2}\right)$ | 2 | $\le \frac{(b-a)h^2}{24}\max\lvert f''\rvert$ |
| Trapezy | $\frac h2\left[f(x_0)+2\sum_{i=1}^{n-1}f(x_i)+f(x_n)\right]$ | 2 | $\le \frac{(b-a)h^2}{12}\max\lvert f''\rvert$ |
| Simpson ($n$ parzyste) | $\frac h3\left[f(x_0)+4\sum_{\text{nieparz.}}f(x_i)+2\sum_{\text{parz.}}f(x_i)+f(x_n)\right]$ | 4 | $\le \frac{(b-a)h^4}{180}\max\lvert f^{(4)}\rvert$ |

Szukanie zer:

| Metoda | Iteracja | Rząd |
|---|---|---|
| Newton | $x_{k+1}=x_k-\dfrac{f(x_k)}{f'(x_k)}$ | 2 (pierwiastek prosty); 1 (wielokrotny) |
| Bisekcja | $c=\frac{a+b}2$, zostaje połowa ze zmianą znaku; $\lvert x_k-r\rvert\le\frac{b-a}{2^{k+1}}$ | 1 (liniowa, gwarantowana) |
| Sieczne | $x_{k+1}=x_k-f(x_k)\dfrac{x_k-x_{k-1}}{f(x_k)-f(x_{k-1})}$ | $\frac{1+\sqrt5}{2}\approx1{,}618$ |

Rząd zbieżności $p$: jeśli $E(n)\approx C n^{-p}$, to $\log E=\log C-p\log n$ — na wykresie log-log błąd leży na prostej o nachyleniu $-p$.

## Stos technologiczny

Vite · TypeScript (`strict`, `noUncheckedIndexedAccess`) · **bez frameworka** (czysty DOM) · własny silnik wykresów na Canvas 2D (osie liniowe i logarytmiczne, DPI-aware, hover) · [math.js](https://mathjs.org/) (parser, pochodna symboliczna; wybrane moduły przez `create`) · [KaTeX](https://katex.org/) · Vitest · ESLint (typescript-eslint). Do testu przeglądarkowego: `playwright-core` + systemowy Chrome (opcjonalnie).

Struktura:

```
src/core/       czysta numeryka, bez DOM: parser, integration, reference, roots, format
src/ui/         widoki, wykresy (Canvas), i18n, stan w URL, KaTeX
tests/          testy jednostkowe (Vitest)
scripts/smoke.mjs   test dymny w prawdziwej przeglądarce + zrzuty ekranu
```

## Uruchomienie

```bash
npm install
npm run dev        # serwer deweloperski
npm run build      # typecheck + build produkcyjny do dist/
npm run preview    # podgląd builda (http://localhost:4173)
```

## Testy i jakość

```bash
npm test           # Vitest: 72 testy
npm run typecheck  # tsc --noEmit
npm run lint       # ESLint
npm run check      # wszystko po kolei + build
```

Testy numeryki sprawdzają m.in.:
- wyniki ręcznie policzone (np. $\int_0^1 x^2dx$ dla $n=2$ każdą metodą), dokładność Simpsona dla sześcianów, trapezów dla funkcji liniowych;
- wartość odniesienia dla znanych całek ($\sin$, $e^x$, arctan, Gauss), osobliwości $1/\sqrt{x}$, załamania i skoki;
- **zaobserwowany rząd zbieżności** każdej z 5 metod na 3 gładkich funkcjach (tolerancja 0,3), degradację Simpsona do rzędu ~1,5 dla $\sqrt{x}$, nadzbieżność trapezów dla funkcji okresowej;
- Newton: zbieżność kwadratowa, pochodna zerowa, rozbieżność ($\sqrt[3]{x}$), cykl, pierwiastek podwójny; bisekcja: liczba kroków, brak przedziału, biegun; sieczne: rząd ≈ 1,6, pozioma sieczna;
- parser: odrzucanie `import(...)`, przypisań, indeksów, obiektów, nieznanych funkcji; poprawność pochodnej symbolicznej; zgodność słowników PL/EN i renderowanie każdego wzoru KaTeX.

`npm run smoke` (po `npm run build && npm run preview`) uruchamia scenariusz w prawdziwym Chrome (Playwright): wpisywanie funkcji, zły input, presety awarii, animacja, tryb krok po kroku, przełączniki języka/motywu, odtworzenie stanu z URL, brak poziomego przewijania na telefonie, brak błędów w konsoli; z `-- --shots` odświeża zrzuty w `docs/screenshots/`.

## Wdrożenie na GitHub Pages

Build używa ścieżek względnych (`base: './'`) i routingu przez `#hash`, więc działa pod dowolnym podadresem bez dodatkowej konfiguracji. W repozytorium jest gotowy workflow `.github/workflows/deploy.yml` (typecheck, lint, testy, build, publikacja `dist/`). Wystarczy w ustawieniach repozytorium wybrać **Pages → Source: GitHub Actions** i wypchnąć gałąź `main`. Ręcznie: `npm run build` i opublikuj zawartość `dist/`.

## Ograniczenia

- Parser rozumie jedną zmienną `x` i wybrany zestaw funkcji (sin, cos, tan, asin, acos, atan, sinh, cosh, tanh, exp, log/ln, log10/lg, log2, sqrt, cbrt, abs, sign, floor, ceil, round, pow, min, max, mod, hypot, atan2); `^` jest potęgą.
- Wartość odniesienia to kwadratura numeryczna, nie wynik symboliczny; dla silnie osobliwych całek interfejs ostrzega, że mogła nie osiągnąć zadanej dokładności.
- $n$ może sięgać 100000 (wyniki i błędy liczone zawsze), ale kształty przybliżenia rysowane są do $n\le 1500$, a ich kontury do ~120 podprzedziałów (czytelność).
- Bundle jest duży (~210 kB gzip), bo zawiera math.js z symboliczną pochodną i KaTeX z fontami.

---

## English summary

**Numerik** is an interactive, browser-based visualizer of numerical methods, built as a portfolio piece from university Python coursework (numerical integration with matplotlib plots, Newton's method). It has two modules:

1. **Numerical integration** — left/right/midpoint rectangles, trapezoids and Simpson's rule for a user-typed $f(x)$, interval and $n$. It draws the approximating shapes, animates $n$, and reports the result, a high-precision reference value (adaptive Gauss–Kronrod G7K15), absolute/relative error, and a **log-log error-vs-$n$ chart** with the observed convergence order of every method next to the theoretical one.
2. **Root finding** — Newton (symbolic or numeric derivative), bisection and secant, with a **step-by-step mode** (tangents, secants, shrinking brackets, iteration table), a convergence comparison, and **failure cases explained in the UI** (zero derivative, divergence, cycles, missing bracket, poles mistaken for roots, multiple roots).

Short explanations with KaTeX formulas, presets, shareable state in the URL, safe expression parsing (math.js, no `eval`), Polish/English UI, dark/light theme, keyboard-accessible and responsive.

**Stack:** Vite, strict TypeScript, no framework, custom Canvas charts, math.js, KaTeX, Vitest, ESLint. **Run:** `npm install && npm run dev`. **Quality:** `npm run check` (typecheck, lint, 72 unit tests, build); `npm run smoke` runs a real-browser scenario via Playwright. **Deploy:** static build with relative base path; a GitHub Pages workflow is included.
