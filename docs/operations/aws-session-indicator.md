# Indicador de sesión AWS en el fork de T3 Code

El icono **AWS** aparece a la izquierda del selector de modelo en el compositor web y de escritorio. Junto a él está el usuario de IAM que usa la CLI cuando nadie indica un perfil: es el que usan los agentes por defecto. Al pulsarlo se ven todas las sesiones de `aws login` del entorno.

| Señal          | Qué significa                                                                                                      |
| -------------- | ------------------------------------------------------------------------------------------------------------------ |
| Punto verde    | STS aceptó las credenciales del usuario en uso.                                                                    |
| Punto amarillo | Hay otra sesión abierta. Los agentes también pueden usarla con `--profile`, así que conviene cerrarla al terminar. |
| Punto gris     | No hay sesión, o no se pudo comprobar (fallo de red, falta la CLI). El desplegable dice cuál de las dos.           |

Hay una fila por usuario, no por perfil: la CLI guarda una sola sesión por usuario y sus perfiles la comparten. **Iniciar sesión** ejecuta `aws login --profile <perfil>` en el entorno y abre el navegador. Si allí se elige otro usuario, la CLI pide confirmación para cambiar el perfil; T3 no responde, el perfil no cambia y la fila avisa. **Cerrar sesión** ejecuta `aws logout`.

Límites:

- `aws login` recibe la respuesta del navegador en `127.0.0.1` del entorno. En un entorno remoto usa `aws login --remote` en su terminal.
- Solo se listan los perfiles con `login_session`. Un perfil nuevo se crea una vez con `aws login --profile <perfil>`.
- Tras cerrar sesión, un programa que ya tenga el token puede usarlo hasta 15 minutos.
- Iniciar y cerrar sesión exige el permiso de terminal en el entorno.

## Cómo se implementó

El primer prototipo usaba un [hook de Claude Code](https://github.com/MiguelSavignano/t3code/commit/2cab08b55ee65e6755053845a6e33d3746e3a3f5), que dependía de arrancar un proceso de Claude. Ahora lo comprueba el servidor de T3, por lo que funciona con cualquier modelo.

- [`ComposerControlsBar.tsx`](../../apps/web/src/components/chat/ComposerControlsBar.tsx) coloca el [indicador y su desplegable](../../apps/web/src/components/chat/ComposerAwsSession.tsx) justo antes del selector de modelo.
- [`AwsSession.ts`](../../apps/server/src/provider/AwsSession.ts) lee los perfiles de `~/.aws/config`, pregunta a STS una vez por usuario y ejecuta `aws login` y `aws logout`. Las credenciales nunca pasan por T3.
- El enlace del desplegable es un `<a target="_blank">`. [La ventana de Electron](../../apps/desktop/src/window/DesktopWindow.ts) entrega los enlaces externos al sistema operativo. En el navegador, el enlace abre una pestaña de forma normal.

## Compilar y probar

Consulta los [requisitos de compilación](./00_development.md#linux-appimage-prerequisites) para el escritorio. Desde la raíz del fork en Linux x64:

```bash
git switch feat/aws-profiles-login
vp i
# Con una glibc posterior a la 2.39 (`ldd --version`), la AppImage solo sirve en esta máquina o en una igual.
export T3CODE_DESKTOP_GLIBC_CEILING="$(getconf GNU_LIBC_VERSION | cut -d" " -f2)"
vp run dist:desktop:artifact --platform linux --target AppImage --arch x64 --build-version 0.1.15
```

La AppImage queda en `release/T3-Code-0.1.15-x86_64.AppImage`. Para probar el cliente web durante el desarrollo, ejecuta `vp run dev` y abre el enlace local que imprime el servidor.

Abre un hilo nuevo y pulsa el icono sin enviar un mensaje. Debe mostrar el usuario de `aws sts get-caller-identity` y una fila por usuario de `aws login`. Para reproducir la detección de errores desde el repositorio:

```bash
cd apps/server
vp test run src/provider/AwsSession.test.ts
```

## Instalación local en Ubuntu junto a la app oficial

La instalación local usa una carpeta de datos propia y aparece como **T3 AWS (fork local)**. Las siguientes instrucciones reproducen el lanzador y el manejador de enlaces para GNOME. El manejador devuelve a Ubuntu la configuración original de la sesión de escritorio cuando abre enlaces web. Así, Chrome puede reutilizar el perfil del usuario aunque el fork tenga directorios XDG independientes.

Ejecuta este bloque desde la raíz del fork después de compilar la AppImage:

```bash
fork_dir="$HOME/.local/share/t3-aws-preview"
install -d -m 700 "$fork_dir/config" "$fork_dir/data/userdata" "$fork_dir/xdg-data/applications"
touch "$fork_dir/data/userdata/cli-command-first-launch"
install -d "$HOME/.local/share/applications"
install -m 755 release/T3-Code-0.1.15-x86_64.AppImage "$fork_dir/T3-AWS-preview.AppImage"

cat > "$fork_dir/launch" <<'SH'
#!/bin/sh
set -eu
unset ELECTRON_RUN_AS_NODE T3CODE_CLI_PATH T3CODE_DESKTOP_HOST_SCOPE T3CODE_THREAD_ID
fork_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
export T3_AWS_HOST_XDG_CONFIG_HOME="${XDG_CONFIG_HOME:-}"
export T3_AWS_HOST_XDG_DATA_HOME="${XDG_DATA_HOME:-}"
export T3_AWS_HOST_XDG_CONFIG_DIRS="${XDG_CONFIG_DIRS:-}"
export T3_AWS_HOST_XDG_DATA_DIRS="${XDG_DATA_DIRS:-}"
export T3CODE_HOME="$fork_dir/data"
export XDG_CONFIG_DIRS="${XDG_CONFIG_HOME:-$HOME/.config}:${XDG_CONFIG_DIRS:-/etc/xdg}"
export XDG_DATA_DIRS="${XDG_DATA_HOME:-$HOME/.local/share}:${XDG_DATA_DIRS:-/usr/local/share:/usr/share}"
export XDG_CONFIG_HOME="$fork_dir/config"
export XDG_DATA_HOME="$fork_dir/xdg-data"
export T3CODE_DISABLE_AUTO_UPDATE=1
export PATH="$HOME/.local/bin:$PATH"
exec "$fork_dir/T3-AWS-preview.AppImage" "$@"
SH

cat > "$fork_dir/open-web-link" <<'SH'
#!/bin/sh
set -eu
restore() {
  if [ -n "$2" ]; then
    export "$1=$2"
  else
    unset "$1"
  fi
}
restore XDG_CONFIG_HOME "${T3_AWS_HOST_XDG_CONFIG_HOME:-}"
restore XDG_DATA_HOME "${T3_AWS_HOST_XDG_DATA_HOME:-}"
restore XDG_CONFIG_DIRS "${T3_AWS_HOST_XDG_CONFIG_DIRS:-}"
restore XDG_DATA_DIRS "${T3_AWS_HOST_XDG_DATA_DIRS:-}"
exec /usr/bin/xdg-open "$@"
SH
chmod 700 "$fork_dir/launch" "$fork_dir/open-web-link"

cat > "$fork_dir/xdg-data/applications/local-t3-aws-open-web-link.desktop" <<DESKTOP
[Desktop Entry]
Type=Application
Name=Open in system browser
Exec="$fork_dir/open-web-link" %u
NoDisplay=true
Terminal=false
MimeType=x-scheme-handler/http;x-scheme-handler/https;
DESKTOP

for scheme in http https; do
  env XDG_CONFIG_HOME="$fork_dir/config" XDG_DATA_HOME="$fork_dir/xdg-data" \
    gio mime "x-scheme-handler/$scheme" local-t3-aws-open-web-link.desktop
done

cat > "$HOME/.local/share/applications/local-t3-aws.desktop" <<DESKTOP
[Desktop Entry]
Type=Application
Name=T3 AWS (fork local)
Comment=Compilación local no oficial con indicador de sesión AWS
Exec="$fork_dir/launch"
Icon=applications-development
Terminal=false
Categories=Development;
StartupNotify=true
DESKTOP
```

Abre **T3 AWS (fork local)** desde el menú de Ubuntu. Ejecutar directamente la AppImage omite el lanzador que prepara los directorios y el navegador. Para comprobar el enrutamiento, `gio mime x-scheme-handler/https` en la sesión habitual debe mostrar tu navegador predeterminado. Con los directorios XDG del fork debe mostrar `local-t3-aws-open-web-link.desktop`, que entrega el enlace a esa sesión habitual.
