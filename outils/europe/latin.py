#!/usr/bin/env python3
"""
GGgames - l'Europe du jeu d'avion : les noms ecrits en cyrillique, en grec, en georgien ou en armenien, rendus lisibles en francais.

  latin('Аэродром Андреаполь', 'RU') -> 'Andreapol'
Un nom en arabe, en hebreu ou en tifinagh n'est pas transcrit (les voyelles n'y sont pas ecrites) : on garde sa partie latine, ou rien.
"""
import re, unicodedata

SLAVE_SUD = {'RS', 'ME', 'MK', 'BA', 'HR', 'XK', 'SI'}
CYR = {'а': 'a', 'б': 'b', 'в': 'v', 'г': 'g', 'ґ': 'g', 'д': 'd', 'е': 'e', 'ё': 'io', 'є': 'ie', 'ж': 'j', 'з': 'z', 'и': 'i', 'і': 'i', 'ї': 'ï', 'й': 'ï', 'к': 'k', 'л': 'l', 'м': 'm', 'н': 'n',
       'о': 'o', 'п': 'p', 'р': 'r', 'с': 's', 'т': 't', 'у': 'ou', 'ў': 'ou', 'ф': 'f', 'х': 'kh', 'ц': 'ts', 'ч': 'tch', 'ш': 'ch', 'щ': 'chtch', 'ъ': '', 'ы': 'y', 'ь': '', 'э': 'e', 'ю': 'iou', 'я': 'ia'}
SUD = dict(CYR, **{'у': 'u', 'х': 'h', 'ц': 'c', 'ч': 'č', 'ш': 'š', 'ж': 'ž', 'ђ': 'đ', 'ј': 'j', 'љ': 'lj', 'њ': 'nj', 'ћ': 'ć', 'џ': 'dž', 'ѓ': 'gj', 'ќ': 'kj', 'ѕ': 'dz', 'ъ': 'a'})
GREC = {'α': 'a', 'β': 'v', 'γ': 'g', 'δ': 'd', 'ε': 'e', 'ζ': 'z', 'η': 'i', 'θ': 'th', 'ι': 'i', 'κ': 'k', 'λ': 'l', 'μ': 'm', 'ν': 'n', 'ξ': 'x', 'ο': 'o', 'π': 'p', 'ρ': 'r', 'σ': 's', 'ς': 's', 'τ': 't',
        'υ': 'y', 'φ': 'ph', 'χ': 'ch', 'ψ': 'ps', 'ω': 'o'}
GEO = dict(zip('აბგდევზთიკლმნოპჟრსტუფქღყშჩცძწჭხჯჰ', 'a b g d e v z t i k l m n o p j r s t ou p k gh q ch tch ts dz ts tch kh dj h'.split()))
ARM = dict(zip('աբգդեզէըթժիլխծկհձղճմյնշոչպջռսվտրցւփքօֆև', 'a b g d e z e e t j i l kh ts k h dz gh tch m y n ch o tch p dj r s v t r ts v p k o f ev'.split()))
GENRES = re.compile(r'(міжнародний|международный|меѓународен|војни|спортски|спортивный|военный|військовий|стратиотико)?\s*(аэродром|аеродром|аеропорт|аэропорт|летище|летовище|взлётно-посадочная полоса|посадочная площадка|посадкова площадка|'
                    r'вертодром|дельтадром|аэроклуб|аероклуб|авиабаза|авіабаза|διεθνές αεροδρόμιο|στρατιωτικό αεροδρόμιο|αεροδρόμιο|αερολιμένας|αεροδιάδρομος|πεδίο προσγείωσης)\b\s*', re.I)
COMMUNES = re.compile(r'\s*\b(городское поселение|сельское поселение|район|раён|міська громада|сільська громада|селищна громада|городской округ|муниципальный округ)\b\s*', re.I)


def autre(c):
    o = ord(c)
    return 0x370 <= o < 0x600 or 0x600 <= o < 0x780 or 0x10a0 <= o < 0x1100 or 0x1f00 <= o < 0x2000 or 0x2d00 <= o < 0x2d80


def latin(s, cp=''):
    if not s or not any(autre(c) for c in s):
        return s
    if any(0x590 <= ord(c) < 0x780 or 0x2d30 <= ord(c) < 0x2d80 for c in s):
        s = ''.join(' ' if autre(c) else c for c in s)
        s = re.sub(r'\s+', ' ', s).strip(' -/.,')
        return s if sum(c.isalpha() for c in s) > 2 else ''
    s = COMMUNES.sub(' ', GENRES.sub(' ', re.sub(r'[«»„“”"]', ' ', s)))
    s = re.sub(r'\s+', ' ', s).strip(' -/.,')
    t = SUD if cp in SLAVE_SUD else CYR
    s = unicodedata.normalize('NFC', ''.join(c for c in unicodedata.normalize('NFD', s) if not ('GREEK' in unicodedata.name(c, '') and unicodedata.combining(c))))
    s = re.sub('ου', 'ou', s)
    out = ''
    for k, c in enumerate(s):
        b = c.lower()[:1]                            # « İ » en minuscule fait deux caracteres
        b = ''.join(q for q in unicodedata.normalize('NFD', b) if not unicodedata.combining(q)) if 0x370 <= ord(b) < 0x400 or 0x1f00 <= ord(b) < 0x2000 else b
        q = t.get(b, GREC.get(b, GEO.get(b, ARM.get(b))))
        if q is None:
            q = c if not autre(c) else ''
        elif c != c.lower():
            q = q[:1].upper() + q[1:] if k + 1 >= len(s) or s[k + 1] == s[k + 1].lower() or not s[k + 1].isalpha() else q.upper()
        out += q
    if cp not in SLAVE_SUD:                          # Александров -> Aleksandrov ; Белый -> Bely ; Синий -> Sini ; Аксай -> Aksaï
        out = re.sub(r'(?<=y)ï\b', '', re.sub(r'(?<=i)ï\b', '', out))
    out = re.sub(r'\s+', ' ', out).strip(' -/.,')
    return out[:1].upper() + out[1:]


if __name__ == '__main__':
    for a, b, c in (('Аэродром Андреаполь', 'RU', 'Andreapol'), ('Міжнародний аеропорт «Донецьк» імені', 'UA', 'Donetsk imeni'), ('Сјеница', 'RS', 'Sjenica'), ('Σκιάθος Island National', 'GR', 'Skiathos Island National'),
                    ('Αεροδρόμιο Λαμίας', 'GR', 'Lamias'), ('Guemar - مطار قمار بالوادي', 'DZ', 'Guemar'), ('مطار بنغازي الجديد', 'LY', ''), ('Серебряный Бор', 'RU', 'Serebriany Bor'), ('Цимлянское городское поселение', 'RU', 'Tsimlianskoe'),
                    ('Ստեփանավան', 'AM', 'Stepanavan'), ('ქობულეთი', 'GE', 'Kobouleti'), ('Орёл', 'RU', 'Oriol'), ('Nice', 'FR', 'Nice'), ('Άργος Ορεστικό', 'GR', 'Argos Orestiko'), ('Молодёжный', 'RU', 'Molodiojny')):
        r = latin(a, b)
        print('ok ' if r == c else 'NON', a, '->', r, '' if r == c else '(voulu : %s)' % c)
