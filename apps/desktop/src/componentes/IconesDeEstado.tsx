// Ícones de mudo e ensurdecido, separados: os dois aparecem juntos quando valem os dois.
// Vermelho: foi um admin, no servidor inteiro. Sem cor: a própria pessoa escolheu.
import { HeadphoneOff, MicOff } from "lucide-react";

export default function IconesDeEstado({ mudo, surdo, mudoServidor, surdoServidor, tamanho = 14 }: {
  mudo: boolean;
  surdo: boolean;
  mudoServidor: boolean;
  surdoServidor: boolean;
  tamanho?: number;
}) {
  return (
    <>
      {(mudo || mudoServidor) && (
        <MicOff
          className={mudoServidor ? "estado-servidor" : undefined}
          aria-label={mudoServidor ? "silenciado no servidor" : "no mudo"}
          size={tamanho}
        >
          <title>{mudoServidor ? "Silenciado no servidor inteiro por um admin" : "No mudo"}</title>
        </MicOff>
      )}
      {(surdo || surdoServidor) && (
        <HeadphoneOff
          className={surdoServidor ? "estado-servidor" : undefined}
          aria-label={surdoServidor ? "ensurdecido no servidor" : "ensurdecido"}
          size={tamanho}
        >
          <title>{surdoServidor ? "Ensurdecido no servidor inteiro por um admin" : "Ensurdecido"}</title>
        </HeadphoneOff>
      )}
    </>
  );
}
