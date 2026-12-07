Hier legt der Server stündlich `report.json` ab (Timer `srp-security-report.timer`, eingerichtet mit
`sudo fedora-hardening/scripts/install-security-report.sh`). Das Backend liest die Datei nur und zeigt sie
unter Administration → Sicherheit an. Die Datei ist nicht im Git.
