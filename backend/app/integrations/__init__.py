"""Camada de integrações nativas com o Ubuntu Server 26.04.

Responsável por encapsular chamadas controladas a utilitários e daemons do
sistema operacional (ex.: samba-tool, Kea DHCP, Netplan, systemctl) sem expor
execução arbitrária de shell nas rotas HTTP.
"""
