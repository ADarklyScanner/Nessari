#!/usr/bin/env python3
"""Builds Nessari's library (library/*.txt) from public-domain scans and transcriptions.

Run on a computer, not the phone:  python3 library/build.py
Each book is fetched from archive.org or Project Gutenberg, cleaned (scan boilerplate off, the long s read as s,
words split over a line joined again, runs of spaces and blank lines closed up) and written with a short header
that her server reads: Title, Author, Year, Language, Source, Note. Only editions out of copyright are listed;
modern forewords, notes and translations are left out (see library/README.md).
"""
import json, os, re, sys, time, urllib.parse, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
IA = "https://archive.org/download/{id}/{file}"
PG = "https://www.gutenberg.org/cache/epub/{n}/pg{n}.txt"

BOOKS = [
    # slug, title, author, year, language, sources [(kind, id, file)], note, cut (start marker, end marker)
    dict(slug="abramelin", title="The Book of the Sacred Magic of Abramelin the Mage", author="Abraham of Worms; translated by S. L. MacGregor Mathers",
         year="1898 (1900 printing)", lang="English", src=[("ia", "sacred-magic-abramelin", f"Abramelin_{i}_djvu.txt") for i in (1, 2, 3)],
         note="OCR of a scan."),
    dict(slug="goetia", title="The Lesser Key of Solomon: Goetia, the Book of Evil Spirits", author="Mathers's translation, as issued by L. W. de Laurence",
         year="1916", lang="English", src=[("pg", "72679")], note="Project Gutenberg transcription."),
    dict(slug="key-of-solomon", title="The Key of Solomon the King (Clavicula Salomonis)", author="translated by S. L. MacGregor Mathers",
         year="1889", lang="English", src=[("ia", "b24884431", "b24884431_djvu.txt")], note="OCR of a scan."),
    dict(slug="ars-notoria", title="Ars Notoria: The Notory Art of Solomon", author="translated by Robert Turner",
         year="1657", lang="English", src=[("ia", "ars_notoria", "ars_notoria_djvu.txt")],
         note="Turner's 1657 text from Benjamin Rowe's 1999 transcription; Rowe's foreword (his copyright) is left out.",
         cut=("June 30, 1999", None)),
    dict(slug="dee-true-relation", title="A True & Faithful Relation of What Passed for Many Yeers Between Dr. John Dee and Some Spirits",
         author="John Dee; edited by Meric Casaubon", year="1659", lang="English", src=[("ia", "truefaithfulrela00deej", "truefaithfulrela00deej_djvu.txt")],
         note="OCR of a 1659 scan: old spelling, and the scanner often read the long s as f."),
    dict(slug="dee-private-diary", title="The Private Diary of Dr. John Dee, and the Catalogue of His Library of Manuscripts",
         author="John Dee; edited by James Orchard Halliwell", year="1842", lang="English", src=[("pg", "19553")], note="Project Gutenberg transcription."),
    dict(slug="agrippa-three-books", title="Three Books of Occult Philosophy or Magic (Book One)", author="Henry Cornelius Agrippa; the 1651 English, edited by Willis F. Whitehead",
         year="1898", lang="English", src=[("ia", "cu31924028928236", "cu31924028928236_djvu.txt")], note="OCR of a scan."),
    dict(slug="agrippa-three-books-complete", title="Three Books of Occult Philosophy (complete: Natural, Celestial, and Ceremonial Magic)",
         author="Henry Cornelius Agrippa; translated by J. F. (James Freake)", year="1651", lang="English",
         src=[("ia", "threebooksoccult", "threebooksoccult_djvu.txt")],
         note="OCR of a scan of the original complete 1651 translation, all three books in one volume."),
    dict(slug="agrippa-fourth-book", title="Henry Cornelius Agrippa's Fourth Book of Occult Philosophy; the Heptameron of Peter de Abano; Arbatel of Magic; Of the Nature of Spirits",
         author="translated by Robert Turner", year="1655", lang="English (the Heptameron's conjurations in Latin)", src=[("ia", "cu31924006718757", "cu31924006718757_djvu.txt")],
         note="OCR of a 1655 scan: old spelling, and the scanner often read the long s as f."),
    dict(slug="scot-discoverie", title="The Discoverie of Witchcraft (with the Pseudomonarchia Daemonum in Book 15)", author="Reginald Scot",
         year="1584 (1886 reprint)", lang="English", src=[("ia", "discoverieofwitc00scot", "discoverieofwitc00scot_djvu.txt")], note="OCR of a scan; old spelling."),
    dict(slug="waite-black-magic", title="The Book of Black Magic and of Pacts (the Grimorium Verum, Grand Grimoire, Red Dragon and others)", author="Arthur Edward Waite",
         year="1910", lang="English", src=[("ia", "A.EWaiteTheBookOfBlackMagicAndOfPacts1910Complete", "A. E Waite - The Book of Black Magic and of Pacts 1910 Complete_djvu.txt")],
         note="OCR of a scan."),
    dict(slug="testament-of-solomon", title="The Testament of Solomon", author="translated by F. C. Conybeare (Jewish Quarterly Review)",
         year="1898", lang="English", src=[("ia", "Cony1899JQRTestamentOfSolomon", "Cony_1899_JQR_Testament_of_Solomon_djvu.txt")], note="OCR of a scan."),
    dict(slug="enoch", title="The Book of Enoch (1 Enoch)", author="translated by R. H. Charles",
         year="1912", lang="English", src=[("ia", "cu31924067146773", "cu31924067146773_djvu.txt")], note="OCR of a scan."),
    dict(slug="kabbalah-unveiled", title="Kabbala Denudata: The Kabbalah Unveiled", author="translated by S. L. MacGregor Mathers",
         year="1887", lang="English", src=[("ia", "b24884443", "b24884443_djvu.txt")], note="OCR of a scan."),
    dict(slug="sepher-yetzirah", title="Sepher Yetzirah: The Book of Formation and the Thirty Two Paths of Wisdom", author="translated by W. Wynn Westcott",
         year="1893 (second edition)", lang="English", src=[("ia", "bookofcreation1893westcottsepheryetzirah", "Book of Creation 1893__westcott___sepher_yetzirah_djvu.txt")],
         note="OCR of a scan."),
    dict(slug="dictionnaire-infernal", title="Dictionnaire infernal", author="Jacques Collin de Plancy",
         year="1863 (sixth edition)", lang="French", src=[("ia", "dictionnaireinfe00coll_1", "dictionnaireinfe00coll_1_djvu.txt")],
         note="OCR of a scan, in French. The 1863 edition is the one with Louis Le Breton's demon engravings."),
    dict(slug="incantation-bowls", title="Aramaic Incantation Texts from Nippur", author="James A. Montgomery",
         year="1913", lang="English (with Aramaic)", src=[("ia", "aramaicincantati00montuoft", "aramaicincantati00montuoft_djvu.txt")],
         note="OCR of a scan; the Aramaic and Hebrew letters came out as garbage, the English is fine."),
    dict(slug="paradise-lost", title="Paradise Lost", author="John Milton", year="1667 (1674 text)", lang="English", src=[("pg", "26")],
         note="Project Gutenberg transcription."),
    dict(slug="blake-marriage", title="The Marriage of Heaven and Hell", author="William Blake", year="1790", lang="English", src=[("pg", "45315")],
         note="Project Gutenberg transcription."),
    dict(slug="levi-transcendental-magic", title="Transcendental Magic: Its Doctrine and Ritual", author="Eliphas Levi; translated by A. E. Waite",
         year="1896", lang="English", src=[("ia", "transcendentalma00leviuoft", "transcendentalma00leviuoft_djvu.txt")], note="OCR of a scan."),
    dict(slug="levi-history-of-magic", title="The History of Magic", author="Eliphas Levi; translated by A. E. Waite",
         year="1913", lang="English", src=[("pg", "70033")], note="Project Gutenberg transcription."),
    dict(slug="barrett-magus", title="The Magus, or Celestial Intelligencer", author="Francis Barrett", year="1801", lang="English",
         src=[("ia", "b22006795", "b22006795_djvu.txt")], note="OCR of a scan."),
    dict(slug="malleus-maleficarum", title="Malleus Maleficarum", author="Heinrich Kramer and Jacob Sprenger; translated by Montague Summers",
         year="1928", lang="English", src=[("ia", "b3136245x", "b3136245x_djvu.txt")],
         note="OCR of a scan. The original is 1486; this English translation entered the public domain in the US on January 1, 2024."),
    dict(slug="mead-pistis-sophia", title="Pistis Sophia: A Gnostic Gospel", author="translated by G. R. S. Mead", year="1896", lang="English",
         src=[("ia", "pistissophia00mead", "pistissophia00mead_djvu.txt")], note="OCR of a scan."),
    dict(slug="mead-fragments-of-a-faith-forgotten", title="Fragments of a Faith Forgotten", author="G. R. S. Mead", year="1906", lang="English",
         src=[("ia", "fragmentsoffaith00meaduoft", "fragmentsoffaith00meaduoft_djvu.txt")], note="OCR of a scan."),
    dict(slug="mead-thrice-greatest-hermes", title="Thrice-Greatest Hermes: Studies in Hellenistic Theosophy and Gnosis (Volume 1)",
         author="translated by G. R. S. Mead", year="1906", lang="English", src=[("ia", "thricegreatesthe01hermuoft", "thricegreatesthe01hermuoft_djvu.txt")],
         note="OCR of a scan; the prolegomena and Volume 1 of three."),
    dict(slug="mather-wonders-invisible-world", title="The Wonders of the Invisible World", author="Cotton Mather", year="1693 (1862 reprint)", lang="English",
         src=[("pg", "28513")], note="Project Gutenberg transcription; his own account of the Salem witch trials."),
    dict(slug="byron-cain", title="Cain: A Mystery", author="Lord Byron (with an 1830 commentary)", year="1821 (1830 edition)", lang="English",
         src=[("ia", "lordbyronscainmy00byrouoft", "lordbyronscainmy00byrouoft_djvu.txt")], note="OCR of a scan; the play comes with a long commentary."),
]


def fetch(url, tries=4):
    for n in range(tries):                         # archive.org hands out the odd 500: try again, slower each time
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (Nessari library builder)"})
            with urllib.request.urlopen(req, timeout=300) as r:
                return r.read().decode("utf-8", "replace")
        except Exception:
            if n == tries - 1: raise
            time.sleep(5 * 2 ** n)


def source_url(s):
    return PG.format(n=s[1]) if s[0] == "pg" else IA.format(id=s[1], file=urllib.parse.quote(s[2]))


def page_url(s):
    return f"https://www.gutenberg.org/ebooks/{s[1]}" if s[0] == "pg" else f"https://archive.org/details/{s[1]}"


BOILER = [
    re.compile(r"This is a digital copy of a book that was preserved.*?books\s*\.\s*[gq]oo[gq]le\s*\.\s*com\s*/?", re.S),   # (the scan may spell it "qooqle")
    re.compile(r"^.*(?:Digitized by|Original from|Google$|UNIVERSITY OF [A-Z]+ ?\.?$|There are no known copyright restrictions|The original of this book is in|archive\.org/details/).*$", re.M),
]


def clean(t, kind):
    if kind == "pg":
        a = t.find("*** START OF"); b = t.find("*** END OF")
        if a >= 0: t = t[t.find("\n", a) + 1:]
        if b >= 0: t = t[:t.find("*** END OF")]
    t = BOILER[0].sub("(Scanned by Google Books from a library copy.)", t)
    for rx in BOILER[1:]: t = rx.sub("", t)
    t = t.replace("\r", "").replace("ſ", "s").replace("­", "")
    t = re.sub(r"([a-z])-[ \t]*\n[ \t]*([a-z])", r"\1\2", t)          # words split over a line
    t = re.sub(r"[ \t]+", " ", t)
    t = re.sub(r"(?m)^ +| +$", "", t)
    t = "\n".join(l for l in t.split("\n") if not l or len(re.findall(r"[A-Za-zÀ-ÿ]", l)) >= 2)   # lines of scan noise
    t = re.sub(r"\n{3,}", "\n\n", t)
    return t.strip() + "\n"


def main(only=None):
    out = []
    for b in BOOKS:
        if only and b["slug"] not in only: continue
        try: text = "\n\n".join(clean(fetch(source_url(s)), s[0]) for s in b["src"])
        except Exception as e: print(f"{b['slug']:24} FAILED: {e}", flush=True); continue
        if b.get("cut"):
            a, z = b["cut"]
            if a: i = text.find(a); text = text[i + len(a):] if i >= 0 else text
            if z: j = text.find(z); text = text[:j] if j >= 0 else text
        head = "\n".join([f"Title: {b['title']}", f"Author: {b['author']}", f"Year: {b['year']}", f"Language: {b['lang']}",
                          "Source: " + " ; ".join(page_url(s) for s in b["src"]), f"Note: {b['note']}", "", ""])
        with open(os.path.join(HERE, b["slug"] + ".txt"), "w", encoding="utf-8") as f: f.write(head + text.strip() + "\n")
        out.append((b["slug"], len(text)))
        print(f"{b['slug']:24} {len(text):>9,} characters", flush=True)
    return out


if __name__ == "__main__":
    main(sys.argv[1:] or None)
