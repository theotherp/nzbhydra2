# Windows VM Setup for GraalVM Native Builds

This document describes how to set up a headless Windows VM on Linux for building Windows native executables using GraalVM.

## Why This Is Needed

GraalVM native-image doesn't support cross-compilation. To build Windows executables from Linux, you need a Windows environment. A headless VM with SSH access provides CLI-controllable builds.

## Prerequisites

- Linux host with KVM support (`grep -E 'vmx|svm' /proc/cpuinfo`)
- Windows ISO (Windows 10/11)
- VirtIO drivers ISO: https://fedorapeople.org/groups/virt/virtio-win/direct-downloads/stable-virtio/

## Step 1: Install QEMU/KVM

### Ubuntu/Debian

```bash
sudo apt install qemu-kvm libvirt-daemon-system virtinst virt-manager
sudo usermod -aG libvirt,kvm $USER
# Log out and back in for group changes
```

### Fedora

```bash
sudo dnf install @virtualization
sudo systemctl enable --now libvirtd
sudo usermod -aG libvirt $USER
```

### Arch

```bash
sudo pacman -S qemu-full libvirt virt-manager dnsmasq
sudo systemctl enable --now libvirtd
sudo usermod -aG libvirt $USER
```

## Step 2: Create Windows VM

```bash
# Create directory for VMs
mkdir -p ~/vms

# Create disk image (60GB, grows dynamically)
qemu-img create -f qcow2 ~/vms/windows-build.qcow2 60G

# Start installation
virt-install \
  --name windows-build \
  --ram 8192 \
  --vcpus 4 \
  --disk path=~/vms/windows-build.qcow2,format=qcow2,bus=virtio \
  --cdrom /path/to/windows.iso \
  --disk path=/path/to/virtio-win.iso,device=cdrom \
  --os-variant win11 \
  --network network=default,model=virtio \
  --graphics spice
```

This opens a graphical installer. Complete the Windows installation.

**During installation**: Load VirtIO drivers from the second CD-ROM when Windows can't find the disk.

## Step 3: Windows VM Configuration

After Windows is installed, perform these steps inside the VM:

### Install VirtIO Drivers

- Open Device Manager
- Update any devices with missing drivers using the VirtIO CD-ROM

### Install OpenSSH Server

Open PowerShell as Administrator:

```powershell
# Install OpenSSH Server
Add-WindowsCapability -Online -Name OpenSSH.Server~~~~0.0.1.0

# Start and enable the service
Start-Service sshd
Set-Service -Name sshd -StartupType Automatic

# Configure firewall (usually automatic)
New-NetFirewallRule -Name sshd -DisplayName 'OpenSSH Server' -Enabled True -Direction Inbound -Protocol TCP -Action Allow -LocalPort 22
```

### Install Build Tools

1. **GraalVM Community Edition**
    - Download from https://github.com/graalvm/graalvm-ce-builds/releases
    - Extract to `C:\Program Files\graalvm`
    - Set `JAVA_HOME` and add to `PATH`

2. **Visual Studio Build Tools**
    - Download from https://visualstudio.microsoft.com/visual-cpp-build-tools/
    - Install "Desktop development with C++" workload
    - Required for native-image on Windows

3. **Maven**
    - Download from https://maven.apache.org/download.cgi
    - Extract and add `bin` to `PATH`

4. **Git** (optional, if syncing via git instead of rsync)
    - Download from https://git-scm.com/download/win

### Configure Static IP (Recommended)

In Windows Network Settings, set a static IP like `192.168.122.100` to make SSH scripting easier.

### Set Up SSH Key Authentication

From your Linux host:

```bash
ssh-copy-id builder@192.168.122.100
```

## Step 4: VM Management Commands

```bash
# Start VM (headless)
virsh start windows-build

# Check running VMs
virsh list

# Get VM IP address
virsh domifaddr windows-build

# Shutdown gracefully
virsh shutdown windows-build

# Force stop
virsh destroy windows-build

# Create snapshot (recommended after setup)
virsh snapshot-create-as windows-build clean-setup "Fresh install with build tools"

# Restore snapshot
virsh snapshot-revert windows-build clean-setup
```

## Step 5: Build Script

Create `build-windows.sh` in the project root:

```bash
#!/bin/bash
set -e

VM_NAME="windows-build"
WIN_USER="builder"
WIN_HOST="192.168.122.100"
PROJECT_DIR="$(cd "$(dirname "$0")" && pwd)"
BUILD_DIR="C:\\Users\\$WIN_USER\\nzbhydra2"

echo "=== Windows Native Build ==="

# Start VM if not running
if ! virsh list --name | grep -q "^${VM_NAME}$"; then
    echo "Starting Windows VM..."
    virsh start "$VM_NAME"
    echo "Waiting for VM to boot..."
    sleep 60
fi

# Wait for SSH to be available
echo "Waiting for SSH..."
until ssh -o ConnectTimeout=5 -o StrictHostKeyChecking=no "$WIN_USER@$WIN_HOST" "echo ready" 2>/dev/null; do
    sleep 5
done
echo "SSH is ready"

# Sync source code
echo "Syncing source code..."
rsync -avz --delete \
    --exclude 'target/' \
    --exclude '.git/' \
    --exclude '.idea/' \
    --exclude '*.iml' \
    "$PROJECT_DIR/" \
    "$WIN_USER@$WIN_HOST:nzbhydra2/"

# Run build
echo "Running build..."
ssh "$WIN_USER@$WIN_HOST" "cd nzbhydra2 && cmd /c buildCore.cmd"

# Copy artifact back
echo "Copying artifact..."
mkdir -p "$PROJECT_DIR/core/target"
scp "$WIN_USER@$WIN_HOST:nzbhydra2/core/target/core.exe" \
    "$PROJECT_DIR/core/target/core-windows.exe"

echo "=== Build complete: core/target/core-windows.exe ==="

# Uncomment to shutdown VM after build:
# virsh shutdown "$VM_NAME"
```

Make it executable:

```bash
chmod +x build-windows.sh
```

## Usage

```bash
# One command to build Windows executable
./build-windows.sh
```

## Troubleshooting

### VM won't start

```bash
# Check for errors
virsh start windows-build 2>&1

# Check libvirt logs
sudo journalctl -u libvirtd
```

### Can't connect via SSH

```bash
# Check VM is running
virsh list

# Get IP address
virsh domifaddr windows-build

# Check if SSH port is open
nc -zv 192.168.122.100 22
```

### Build fails

SSH into the VM and run the build manually to see full output:

```bash
ssh builder@192.168.122.100
cd nzbhydra2
cmd /c buildCore.cmd
```

### Performance issues

- Ensure KVM is enabled: `lsmod | grep kvm`
- Increase RAM/CPU in VM settings
- Use VirtIO drivers for disk and network

## Notes

- The Windows VM requires a valid Windows license
- First boot after shutdown takes longer (Windows updates, etc.)
- Consider keeping the VM running during development sessions
- Snapshot the VM after successful setup to enable easy recovery

## Actual setup used by this project (win11-ltsc)

The generic steps above are the template. The live build host set up for this repo is:

- **VM:** libvirt domain `win11-ltsc` (German-locale Win11 LTSC). Pinned to `192.168.122.45` via a DHCP reservation, so its IP survives reboots.
- **Access:** SSH alias `winbuild` in `~/.ssh/config` (User `build`, `IdentityFile ~/.ssh/winbuild`). The IP lives in ssh config, not in the repo. `misc/build_windows_vm.py` targets `build@winbuild`.
- **Toolchain paths** (referenced by `buildCore.cmd`): VS Build Tools `C:\BuildTools`, GraalVM `C:\Programme\graalvm\graalvm-community-jdk-25i1-25.0.3`, Maven `C:\tools\apache-maven-3.9.12`, Node 26 `C:\tools\node`.

### Two non-obvious setup steps

1. **SSH key must go in `administrators_authorized_keys`, not the per-user file.** On non-English Windows, the default `sshd_config` rule `Match Group administrators` cannot resolve the localized group to a SID, so it matches *every* user
   (including a non-admin `build`) into the admin branch and reads only `C:\ProgramData\ssh\administrators_authorized_keys`. Put the client public key there, one key per line, with ACL locked to `SYSTEM:F` and `BUILTIN\Administrators:F`,
   inheritance removed:

   ```powershell
   $key = '<your ssh public key>'
   $f = "$env:ProgramData\ssh\administrators_authorized_keys"
   $existing = if (Test-Path $f) { Get-Content $f | Where-Object { $_.Trim() } } else { @() }
   Set-Content -Path $f -Value (@($existing) + $key) -Encoding ascii
   icacls $f /inheritance:r /grant 'SYSTEM:F' /grant 'BUILTIN\Administrators:F'
   Restart-Service sshd
   ```

   (Use `Set-Content` with an explicit array, not `Add-Content`: appending to a file whose last line lacks a trailing newline fuses two keys into one invalid line.)

2. **Install Node 26** for the React UI build and make sure `buildCore.cmd` has it on PATH (it references `C:\tools\node`):

   ```powershell
   $u = "https://nodejs.org/dist/v26.8.1/node-v26.8.1-win-x64.zip"
   Invoke-WebRequest $u -OutFile "$env:TEMP\node.zip"
   Expand-Archive "$env:TEMP\node.zip" C:\tools -Force
   Rename-Item C:\tools\node-v26.8.1-win-x64 C:\tools\node
   ```

`buildCore.cmd` runs a full reactor `mvn clean install` (excluding the release/packaging modules) before `native:compile`, so `core`'s sibling modules (`mapping`, `release-parser`, `sockslib`) resolve from the local repo.

## Moving to a new host

Checklist for bringing the release build back up after the repo moves to a new or reinstalled Linux machine. Every item here has broken a release at least once.

### Python environment for the release scripts

`misc/build_and_release.py` needs `rich` and `click` (`misc/requirements-build.txt`). A venv is tied to the interpreter it was created with: when that interpreter disappears (for example a removed Homebrew/linuxbrew Python),
`source .venv/bin/activate` still succeeds, but `.venv/bin/python3` is a dangling symlink and the shell silently falls through to the system `python3`, which fails with `No module named 'rich'`. Recreate it:

```bash
rm -rf .venv && /usr/bin/python3 -m venv .venv && .venv/bin/pip install -r misc/requirements-build.txt
```

### Moving the VM itself

The VM lives in the **system** libvirt instance (`qemu:///system`), disk at `/var/lib/libvirt/images/win11-ltsc.qcow2`. To move it, copy the disk and the domain definition:

```bash
virsh -c qemu:///system dumpxml win11-ltsc > win11-ltsc.xml   # old host
# copy win11-ltsc.xml and the qcow2 to the same path on the new host, then:
virsh -c qemu:///system define win11-ltsc.xml
```

Your user must be in the `libvirt` group to manage system domains without sudo. `virsh` without `-c` connects to `qemu:///session` on some setups and then reports `failed to get domain 'win11-ltsc'`. `misc/build_windows_vm.py`
therefore always passes `-c qemu:///system`. For interactive use, `export LIBVIRT_DEFAULT_URI=qemu:///system`.

### Host networking

1. **DHCP reservation.** The `winbuild` ssh alias expects the VM at `192.168.122.45`. A fresh `default` network has no reservation, so re-add it with the VM's MAC (`virsh -c qemu:///system domiflist win11-ltsc`):

   ```bash
   virsh -c qemu:///system net-update default add ip-dhcp-host \
     "<host mac='<VM MAC>' name='win11-ltsc' ip='192.168.122.45'/>" --live --config
   ```

2. **Host firewall.** With ufw (default policies INPUT/FORWARD `DROP`), the guest's DHCP request never reaches dnsmasq and the guest falls back to a `169.254.x.x` address. NAT to the internet (Maven Central, npm) is blocked
   too. Symptoms: `virsh net-dhcp-leases default` stays empty, `journalctl -k` shows `[UFW BLOCK] IN=virbr0`. Fix:

   ```bash
   sudo ufw allow in on virbr0
   sudo ufw route allow in on virbr0
   sudo ufw route allow out on virbr0
   ```

   A running guest picks up the new lease after a link bounce:
   `virsh -c qemu:///system domif-setlink win11-ltsc vnet0 down; virsh -c qemu:///system domif-setlink win11-ltsc vnet0 up`.

3. **Windows network profile.** A recreated libvirt network has a new gateway MAC, so Windows treats it as an unknown network, gives it the *Public* profile, and drops inbound SSH. ARP resolves but TCP to port 22 times out.
   Fix inside the guest, in an admin PowerShell:

   ```powershell
   Get-NetConnectionProfile | Set-NetConnectionProfile -NetworkCategory Private
   Get-NetFirewallRule | ? DisplayName -like '*SSH*' | Set-NetFirewallRule -Enabled True -Profile Any
   Set-Service sshd -StartupType Automatic; Start-Service sshd
   ```

   With the rule on `Profile Any` this should not recur, but check it if SSH times out after any host network change.

### SSH client side

Copy `~/.ssh/winbuild` (private key, mode 600) and the `winbuild` block from `~/.ssh/config` to the new host:

```
Host winbuild
    HostName 192.168.122.45
    User build
    IdentityFile ~/.ssh/winbuild
    IdentitiesOnly yes
```

If the key is lost, generate a new one and put its public half into `administrators_authorized_keys` as described above. The build script uses the key only; the `build` user's password is never needed.

### Getting files into the guest without SSH

The VM has no QEMU guest agent and no SPICE guest tools, so the console has no shared clipboard. To hand the guest a script, put it on a virtual CD:

```bash
mkdir -p /tmp/vmfiles && chmod 755 /tmp/vmfiles          # must be readable by the qemu user
genisoimage -J -r -V FILES -o /tmp/vmfiles/files.iso <dir with files>
virsh -c qemu:///system change-media win11-ltsc sdb /tmp/vmfiles/files.iso --insert --live
# ... run it in the guest, then:
virsh -c qemu:///system change-media win11-ltsc sdb --eject --live
```

libvirt chowns the attached ISO to the qemu user, so a rebuilt image needs a new file name (or sudo to delete the old one). Don't put the ISO in a directory only your user can traverse.

### Verify

```bash
ssh -o BatchMode=yes winbuild exit && echo ok
python3 misc/build_windows_vm.py --version <current project version>
```

The script starts the VM if needed, syncs the working tree, builds, checks `core.exe -version` and copies `core.exe` plus DLLs into `releases/windows-release/include`. If it started the VM, it shuts it down again afterwards.

### Other release prerequisites on the host

- `githubtoken.txt` and `discordtoken.txt` in the project root (not committed), read by `build_and_release.py`'s `load_tokens` step.
- Docker running: the Linux amd64 core is built in Docker (`misc/buildLinuxCore/amd64`).
- `gh` authenticated: the arm64 core is built on a GitHub runner via `misc/build_arm64_on_github.py`.
