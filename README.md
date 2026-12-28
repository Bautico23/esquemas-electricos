# Esquemas eléctricos

Editor de esquemas eléctricos que corre entero en el navegador, sin servidor ni instalación.
Funciona en la PC y en el celular.

## Qué se puede hacer

- **35 componentes** con símbolos estándar: resistencias, potenciómetro, LDR, termistor,
  capacitores, bobina, fusible, transformador, diodos, LED, Zener, transistores NPN/PNP,
  MOSFET, amplificador operacional, circuito integrado de 8 patitas, bloque genérico,
  pila, fuentes CC/CA/de corriente, tierra, VCC, interruptor, pulsador, relé, lámpara,
  motor, zumbador, voltímetro, amperímetro, borne y texto libre.
- **Colocar, mover, rotar y espejar** componentes. Todo encaja en una cuadrícula.
- **Cables** con esquinas rectas. Al mover un componente, los cables pegados lo siguen.
  Donde se juntan tres conexiones aparece el punto de unión.
- **Etiquetas** con nombre (R1, C2…) y valor (10 kΩ, 100 nF…), que se pueden arrastrar.
- Símbolos estilo **IEC** (europeo) o **ANSI** (americano).
- **Deshacer y rehacer**, copiar, pegar, duplicar y selección con recuadro.
- **Guardado automático** en el navegador, y **guardar/abrir** archivos `.esquema.json`.
- **Exportar** a PNG o SVG, imprimir y sacar la **lista de materiales** en CSV.
- En **español, inglés y hebreo** (con la página de derecha a izquierda en hebreo). El idioma se elige en *Archivo → Idioma*.
- **Simulación** de corriente continua: tocás interruptores y pulsadores y ves la corriente moverse por los cables, los LED y lámparas se prenden, el motor gira y los medidores muestran su lectura.
- **Vista 3D** del circuito sobre una placa, que se gira con el dedo o el mouse.
- Modo claro y oscuro.

## Cómo usarla

Abrí `index.html` en el navegador. No hace falta nada más.

1. Elegí un componente de la lista y hacé clic en el lienzo (en el celu: «Componentes» y tocá).
2. Para conectar, hacé clic en una patita y después en otra patita o en un cable.
   Cada clic en el medio agrega una esquina.
3. Tocá un componente para cambiarle el nombre y el valor.

### Atajos de teclado

| Tecla | Acción | Tecla | Acción |
|---|---|---|---|
| `V` | Mover / seleccionar | `W` | Cable |
| `T` | Texto | `R` | Rotar |
| `X` | Espejar | `Supr` | Borrar |
| `Ctrl+D` | Duplicar | `Ctrl+C` / `Ctrl+V` | Copiar / pegar |
| `Ctrl+Z` | Deshacer | `Ctrl+Y` | Rehacer |
| `Ctrl+S` | Guardar archivo | `F` | Ver todo |
| `/` | Cambiar el codo del cable | `Esc` | Terminar / cancelar |

Con el mouse, la rueda hace zoom y el botón derecho mueve la vista.
En el celu, dos dedos hacen zoom y un dedo sobre el fondo mueve la vista.

## Archivos

- `index.html`: la página.
- `style.css`: el diseño.
- `i18n.js`: los textos en los tres idiomas.
- `symbols.js`: los símbolos de los componentes (para agregar uno nuevo, se suma acá).
- `app.js`: el editor.
- `sim.js`: la simulación.
- `view3d.js`: la vista 3D (usa three.js desde jsDelivr, hace falta internet).
