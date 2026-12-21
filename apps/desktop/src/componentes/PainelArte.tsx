import gatoPet from "../assets/gato-pet-v3.webp";

// Painel da esquerda: papel com retícula, título em duas linhas e o mascote.
// A arte é a mesma nas telas de entrada e de cadastro.
export default function PainelArte() {
  return (
    <aside className="arte">
      <div className="arte__topo" aria-hidden="true">
        <span className="arte__selo">MS / 01</span>
        <span className="arte__faixa" />
      </div>

      <p className="arte__titulo">
        <span className="arte__titulo-linha">Morro da</span>{" "}
        <span className="arte__titulo-linha arte__titulo-linha--destaque">Sapazana</span>
      </p>

      <div className="arte__gato">
        <img
          src={gatoPet}
          alt="Mascote do Morro da Sapazana: um gato feito de garrafas PET transparentes, com olhos turquesa."
          width={1000}
          height={1000}
          decoding="async"
          draggable={false}
        />
      </div>
    </aside>
  );
}
