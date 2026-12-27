interface BrandLogoProps {
  className?: string
}

/** Marca visual compartida; el protocolo local mantiene el asset disponible offline. */
export function BrandLogo({ className = '' }: BrandLogoProps): JSX.Element {
  return (
    <img
      src="moya://brand/moya-logo.png"
      alt=""
      aria-hidden="true"
      draggable={false}
      className={className}
    />
  )
}
