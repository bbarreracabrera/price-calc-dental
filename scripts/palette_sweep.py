#!/usr/bin/env python3
"""Traduce clases Tailwind de colores fuera de paleta al estándar boutique."""
import re, sys

# (regex, reemplazo) en orden; se aplican todas sobre cada línea.
RULES = [
    # ---- AZUL ----
    (r'\bbg-blue-50\b', 'bg-[#FBFAF8]'),
    (r'\bbg-blue-100\b', 'bg-[#D3A9A0]/10'),
    (r'\bbg-blue-200\b', 'bg-[#D3A9A0]/20'),
    (r'\bbg-blue-500\b', 'bg-[#46523C]'),
    (r'\bbg-blue-600\b', 'bg-[#46523C]'),
    (r'\bbg-blue-700\b', 'bg-[#1a1512]'),
    (r'\btext-blue-400\b', 'text-[#D3A9A0]'),
    (r'\btext-blue-500\b', 'text-[#46523C]'),
    (r'\btext-blue-600\b', 'text-[#46523C]'),
    (r'\btext-blue-700\b', 'text-[#46523C]'),
    (r'\btext-blue-800\b', 'text-[#241F1B]'),
    (r'\bborder-blue-100\b', 'border-[#D3A9A0]/20'),
    (r'\bborder-blue-200\b', 'border-[#D3A9A0]/30'),
    (r'\bborder-blue-300\b', 'border-[#D3A9A0]/40'),
    (r'\bhover:bg-blue-500\b', 'hover:bg-[#1a1512]'),
    (r'\bhover:bg-blue-600\b', 'hover:bg-[#1a1512]'),
    (r'\bhover:bg-blue-700\b', 'hover:bg-[#1a1512]'),
    (r'\bhover:bg-blue-100\b', 'hover:bg-[#D3A9A0]/20'),
    (r'\bhover:bg-blue-50\b', 'hover:bg-[#D9D2C7]/30'),
    (r'\bhover:text-blue-600\b', 'hover:text-[#46523C]'),
    (r'\bhover:border-blue-400\b', 'hover:border-[#D3A9A0]'),
    (r'\bring-blue-100\b', 'ring-[#D3A9A0]/10'),
    (r'\bring-blue-200\b', 'ring-[#D3A9A0]/20'),
    (r'\bfocus:border-blue-500\b', 'focus:border-[#D3A9A0]'),
    (r'\bfocus:ring-blue-200\b', 'focus:ring-[#D3A9A0]/10'),
    # ---- MORADO / VIOLETA / ÍNDIGO / SKY / CYAN / FUCHSIA ----
    (r'\bbg-purple-50\b', 'bg-[#FBFAF8]'),
    (r'\bbg-purple-100\b', 'bg-[#5E554E]/10'),
    (r'\btext-purple-500\b', 'text-[#5E554E]'),
    (r'\btext-purple-600\b', 'text-[#5E554E]'),
    (r'\btext-purple-700\b', 'text-[#5E554E]'),
    (r'\bborder-purple-100\b', 'border-[#D9D2C7]'),
    (r'\bborder-purple-200\b', 'border-[#D9D2C7]'),
    (r'\bhover:bg-purple-100\b', 'hover:bg-[#D9D2C7]/30'),
    (r'\bbg-indigo-50\b', 'bg-[#FBFAF8]'),
    (r'\bbg-indigo-100\b', 'bg-[#5E554E]/10'),
    (r'\btext-indigo-500\b', 'text-[#5E554E]'),
    (r'\btext-indigo-600\b', 'text-[#5E554E]'),
    (r'\bborder-indigo-200\b', 'border-[#D9D2C7]'),
    (r'\bbg-violet-50\b', 'bg-[#FBFAF8]'),
    (r'\btext-violet-600\b', 'text-[#5E554E]'),
    (r'\bbg-sky-50\b', 'bg-[#FBFAF8]'),
    (r'\btext-sky-500\b', 'text-[#46523C]'),
    (r'\btext-sky-600\b', 'text-[#46523C]'),
    (r'\bborder-sky-200\b', 'border-[#D9D2C7]'),
    (r'\bbg-cyan-50\b', 'bg-[#FBFAF8]'),
    (r'\btext-cyan-600\b', 'text-[#46523C]'),
    (r'\bborder-cyan-200\b', 'border-[#D9D2C7]'),
    (r'\bbg-fuchsia-50\b', 'bg-[#D3A9A0]/10'),
    (r'\btext-fuchsia-600\b', 'text-[#B92323]'),
    # ---- ESMERALDA / VERDE / TEAL / LIME ----
    (r'\bbg-emerald-50\b', 'bg-[#5F7A61]/10'),
    (r'\bbg-emerald-100\b', 'bg-[#5F7A61]/15'),
    (r'\btext-emerald-500\b', 'text-[#5F7A61]'),
    (r'\btext-emerald-600\b', 'text-[#5F7A61]'),
    (r'\btext-emerald-700\b', 'text-[#5F7A61]'),
    (r'\bborder-emerald-100\b', 'border-[#5F7A61]/20'),
    (r'\bborder-emerald-200\b', 'border-[#5F7A61]/30'),
    (r'\bhover:bg-emerald-500\b', 'hover:bg-[#46523C]'),
    (r'\bhover:bg-emerald-600\b', 'hover:bg-[#46523C]'),
    (r'\bhover:bg-emerald-100\b', 'hover:bg-[#5F7A61]/20'),
    (r'\bbg-green-50\b', 'bg-[#5F7A61]/10'),
    (r'\bbg-green-100\b', 'bg-[#5F7A61]/15'),
    (r'\btext-green-500\b', 'text-[#5F7A61]'),
    (r'\btext-green-600\b', 'text-[#5F7A61]'),
    (r'\btext-green-700\b', 'text-[#5F7A61]'),
    (r'\bborder-green-100\b', 'border-[#5F7A61]/20'),
    (r'\bborder-green-200\b', 'border-[#5F7A61]/30'),
    (r'\bbg-teal-50\b', 'bg-[#5F7A61]/10'),
    (r'\btext-teal-600\b', 'text-[#5F7A61]'),
    (r'\bborder-teal-200\b', 'border-[#5F7A61]/30'),
    (r'\bbg-lime-50\b', 'bg-[#5F7A61]/10'),
    (r'\btext-lime-600\b', 'text-[#5F7A61]'),
    # ---- ÁMBAR / AMARILLO / NARANJO ----
    (r'\bbg-amber-50\b', 'bg-[#D9A86C]/10'),
    (r'\bbg-amber-100\b', 'bg-[#D9A86C]/20'),
    (r'\btext-amber-500\b', 'text-[#9A6E2C]'),
    (r'\btext-amber-600\b', 'text-[#9A6E2C]'),
    (r'\btext-amber-700\b', 'text-[#9A6E2C]'),
    (r'\btext-amber-800\b', 'text-[#9A6E2C]'),
    (r'\bborder-amber-100\b', 'border-[#D9A86C]/25'),
    (r'\bborder-amber-200\b', 'border-[#D9A86C]/35'),
    (r'\bborder-amber-300\b', 'border-[#D9A86C]/45'),
    (r'\bborder-amber-500\b', 'border-[#D9A86C]'),
    (r'\bhover:bg-amber-100\b', 'hover:bg-[#D9A86C]/25'),
    (r'\bhover:bg-amber-200\b', 'hover:bg-[#D9A86C]/35'),
    (r'\bhover:bg-amber-400\b', 'hover:bg-[#D9A86C]'),
    (r'\bhover:bg-amber-500\b', 'hover:bg-[#9A6E2C]'),
    (r'\bfocus:border-amber-500\b', 'focus:border-[#D9A86C]'),
    (r'\bfocus:ring-amber-200\b', 'focus:ring-[#D9A86C]/30'),
    (r'\bring-amber-200\b', 'ring-[#D9A86C]/30'),
    (r'\bbg-yellow-50\b', 'bg-[#D9A86C]/10'),
    (r'\bbg-yellow-100\b', 'bg-[#D9A86C]/20'),
    (r'\btext-yellow-600\b', 'text-[#9A6E2C]'),
    (r'\btext-yellow-700\b', 'text-[#9A6E2C]'),
    (r'\bbg-yellow-500\b', 'bg-[#D9A86C]'),
    (r'\bbg-yellow-600\b', 'bg-[#9A6E2C]'),
    (r'\bhover:bg-yellow-700\b', 'hover:bg-[#7A5A22]'),
    (r'\bborder-yellow-200\b', 'border-[#D9A86C]/35'),
    (r'\bbg-orange-50\b', 'bg-[#D9A86C]/10'),
    (r'\btext-orange-500\b', 'text-[#9A6E2C]'),
    (r'\btext-orange-600\b', 'text-[#9A6E2C]'),
    (r'\bborder-orange-200\b', 'border-[#D9A86C]/35'),
    # ---- ROSA (no destructivo) ----
    (r'\bbg-rose-50\b', 'bg-[#D3A9A0]/10'),
    (r'\bbg-rose-100\b', 'bg-[#D3A9A0]/20'),
    (r'\btext-rose-500\b', 'text-[#B92323]'),
    (r'\btext-rose-600\b', 'text-[#B92323]'),
    (r'\bborder-rose-100\b', 'border-[#D3A9A0]/25'),
    (r'\bborder-rose-200\b', 'border-[#D3A9A0]/35'),
    (r'\bhover:bg-rose-500\b', 'hover:bg-[#B92323]'),
    (r'\bhover:bg-rose-600\b', 'hover:bg-[#B92323]'),
    (r'\bbg-pink-50\b', 'bg-[#D3A9A0]/10'),
    (r'\btext-pink-600\b', 'text-[#B92323]'),
    (r'\bborder-pink-200\b', 'border-[#D3A9A0]/35'),
    # ---- GRADIENTES ----
    (r'\bfrom-purple-\d+\b', 'from-[#5E554E]'),
    (r'\bto-purple-\d+\b', 'to-[#5E554E]'),
    (r'\bfrom-blue-\d+\b', 'from-[#46523C]'),
    (r'\bto-blue-\d+\b', 'to-[#46523C]'),
    (r'\bfrom-indigo-\d+\b', 'from-[#5E554E]'),
    (r'\bto-indigo-\d+\b', 'to-[#5E554E]'),
    # ---- REDONDEOS PROHIBIDOS ----
    (r'\brounded-2xl\b', 'rounded-[3px]'),
    (r'\brounded-3xl\b', 'rounded-[3px]'),
    (r'\brounded-t-3xl\b', 'rounded-t-[3px]'),
    (r'\brounded-t-2xl\b', 'rounded-t-[3px]'),
    (r'\brounded-b-3xl\b', 'rounded-b-[3px]'),
    (r'\brounded-\[2rem\]', 'rounded-[3px]'),
    (r'\brounded-\[2\.5rem\]', 'rounded-[3px]'),
    (r'\brounded-\[1\.5rem\]', 'rounded-[3px]'),
    (r'\brounded-\[1rem\]', 'rounded-[3px]'),
    (r'\brounded-\[3rem\]', 'rounded-[3px]'),
    (r'\brounded-xl\b', 'rounded-[3px]'),
    (r'\brounded-lg\b', 'rounded-[3px]'),
]

def process(path):
    with open(path, encoding='utf-8') as f:
        lines = f.readlines()
    out, changed = [], 0
    for line in lines:
        orig = line
        for pat, rep in RULES:
            line = re.sub(pat, rep, line)
        if line != orig:
            changed += 1
        out.append(line)
    with open(path, 'w', encoding='utf-8') as f:
        f.writelines(out)
    return changed

if __name__ == '__main__':
    for p in sys.argv[1:]:
        n = process(p)
        print(f'{p}: {n} líneas')
