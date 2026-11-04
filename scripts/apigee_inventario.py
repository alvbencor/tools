#!/usr/bin/env python3
"""
Genera apigee-inventario.json consultando las APIs de gestión de Apigee.
Lee la configuración de config-apigee.json.

Uso:
    python scripts/apigee_inventario.py
"""

import base64
import json
import logging
import os
import ssl
import sys
import urllib.request
import urllib.parse
from datetime import datetime, timezone

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(SCRIPT_DIR)
CONFIG = os.path.join(ROOT, 'config-apigee.json')
OUTPUT = os.path.join(ROOT, 'apigee-inventario.json')

LZS = ['LZ2', 'LZR']
REGIONS = ['WE', 'GER']
ENVS = ['dev', 'pre', 'pro']

logging.basicConfig(level=logging.INFO, format='%(message)s')
log = logging.getLogger(__name__)

# Para entornos con certificados internos
CTX = ssl.create_default_context()
CTX.check_hostname = False
CTX.verify_mode = ssl.CERT_NONE


def build_headers(cfg):
    headers = {'Accept': 'application/json'}
    token = cfg.get('token', '')
    if token:
        headers['Authorization'] = 'Bearer ' + token
    else:
        user = cfg.get('username', '')
        pwd = cfg.get('password', '')
        if user:
            cred = base64.b64encode((user + ':' + pwd).encode()).decode()
            headers['Authorization'] = 'Basic ' + cred
    return headers


def get_json(url, headers):
    req = urllib.request.Request(url, headers=headers)
    with urllib.request.urlopen(req, timeout=30, context=CTX) as resp:
        return json.loads(resp.read().decode('utf-8'))


def fetch_vhosts(base_url, org, env, headers):
    base = '{}/organizations/{}/environments/{}'.format(
        base_url, urllib.parse.quote(org, safe=''), urllib.parse.quote(env, safe=''))
    names = get_json(base + '/virtualhosts', headers)
    if not isinstance(names, list):
        return []
    out = []
    for n in names:
        vh = get_json(base + '/virtualhosts/' + urllib.parse.quote(n, safe=''), headers)
        ssl_info = vh.get('sSLInfo') or {}
        out.append({
            'name': vh.get('name', ''),
            'hostAliases': vh.get('hostAliases', []),
            'port': str(vh.get('port', '')),
            'keyStore': ssl_info.get('keyStore', ''),
            'keyAlias': ssl_info.get('keyAlias', ''),
            'trustStore': ssl_info.get('trustStore', ''),
            'clientAuthEnabled': ssl_info.get('clientAuthEnabled', 'false'),
            'sslEnabled': ssl_info.get('enabled', 'false'),
        })
    return out


def fetch_products(base_url, org, headers):
    url = '{}/organizations/{}/apiproducts?expand=true'.format(
        base_url, urllib.parse.quote(org, safe=''))
    data = get_json(url, headers)
    raw = data if isinstance(data, list) else data.get('apiProduct', [])
    return [{
        'name': p.get('name', ''),
        'proxies': p.get('proxies', []),
        'environments': p.get('environments', []),
        'scopes': p.get('scopes', []),
    } for p in raw]


def fetch_apps(base_url, org, headers):
    url = '{}/organizations/{}/apps?expand=true&rows=10000'.format(
        base_url, urllib.parse.quote(org, safe=''))
    data = get_json(url, headers)
    raw = data if isinstance(data, list) else data.get('app', [])
    out = []
    for a in raw:
        products = []
        for cred in a.get('credentials', []):
            for ap in cred.get('apiProducts', []):
                if isinstance(ap, str):
                    pn, st = ap, ''
                else:
                    pn = ap.get('apiproduct', '')
                    st = ap.get('status', '')
                if pn and not any(x['name'] == pn for x in products):
                    products.append({'name': pn, 'status': st})
        out.append({
            'name': a.get('name', a.get('appId', '')),
            'developer': a.get('developerId', ''),
            'products': products,
        })
    return out


def process(lz, region, env, cfg):
    tag = '{} {} {}'.format(lz, region, env.upper())
    url = (cfg.get('url') or '').rstrip('/')
    org = cfg.get('org', '')
    env_name = cfg.get('env', env)

    if not url or not org:
        log.info('  %s: sin configurar, se omite', tag)
        return None

    log.info('  %s (org: %s)...', tag, org)
    headers = build_headers(cfg)
    result = {'virtualhosts': [], 'products': [], 'apps': []}

    try:
        result['virtualhosts'] = fetch_vhosts(url, org, env_name, headers)
        log.info('    %d virtual hosts', len(result['virtualhosts']))
    except Exception as e:
        log.error('    virtual hosts ERROR: %s', e)

    try:
        result['products'] = fetch_products(url, org, headers)
        log.info('    %d productos', len(result['products']))
    except Exception as e:
        log.error('    productos ERROR: %s', e)

    try:
        result['apps'] = fetch_apps(url, org, headers)
        log.info('    %d apps', len(result['apps']))
    except Exception as e:
        log.error('    apps ERROR: %s', e)

    return result


def main():
    if not os.path.exists(CONFIG):
        log.error('No se encuentra %s', CONFIG)
        sys.exit(1)

    with open(CONFIG, encoding='utf-8') as f:
        config = json.load(f)

    log.info('Generando inventario de Apigee...\n')
    inventario = {
        'generated': datetime.now(timezone.utc).isoformat(),
        'virtualhosts': [],
        'products': [],
        'apps': [],
    }

    for lz in LZS:
        for region in REGIONS:
            for env in ENVS:
                cfg = (config.get(lz) or {}).get(region, {}).get(env)
                if not cfg:
                    continue
                r = process(lz, region, env, cfg)
                if not r:
                    continue
                for item in r['virtualhosts']:
                    item.update({'lz': lz, 'region': region, 'env': env})
                    inventario['virtualhosts'].append(item)
                for item in r['products']:
                    item.update({'lz': lz, 'region': region, 'env': env})
                    inventario['products'].append(item)
                for item in r['apps']:
                    item.update({'lz': lz, 'region': region, 'env': env})
                    inventario['apps'].append(item)

    with open(OUTPUT, 'w', encoding='utf-8') as f:
        json.dump(inventario, f, indent=2, ensure_ascii=False)

    log.info('\n' + '=' * 50)
    log.info('Inventario guardado en: %s', OUTPUT)
    log.info('  %d virtual hosts', len(inventario['virtualhosts']))
    log.info('  %d productos', len(inventario['products']))
    log.info('  %d apps', len(inventario['apps']))


if __name__ == '__main__':
    main()
