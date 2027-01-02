import type { ReactNode } from "react";

/** Marco de las pantallas de contraseña que se abren sin sesión. */
export function MarcoAcceso({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col justify-between bg-acero-50 px-6 py-10">
      <p className="text-lg font-bold tracking-tight text-acero-900">
        Solar<span className="text-solar-500">Quote</span>
      </p>
      <main className="mx-auto w-full max-w-sm">{children}</main>
      <p className="text-center text-xs text-acero-400">SolarQuote · Uso interno de HEXtructure Solar S.A.S.</p>
    </div>
  );
}
