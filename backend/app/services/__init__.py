"""Camada de serviços (regras de negócio) do backend OPNServer.

Cada módulo principal da V1 (Active Directory, DNS, DHCP, Fileserver e Rede)
deve concentrar aqui suas validações, fluxos transacionais e gravação de
trilha de auditoria no SQLite antes de acionar integrações com o sistema Linux.
"""
