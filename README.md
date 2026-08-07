# aws-s3-files

Utilitários Node.js para trabalhar com arquivos no Amazon S3.

## Pré-requisitos

- Node.js 18+
- Credenciais AWS configuradas (variáveis `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY`, profile em `~/.aws/credentials` ou IAM role)

```
[default]
aws_access_key_id = SUA_KEY
aws_secret_access_key = SUA_SECRET
```
- Região AWS via `AWS_REGION` ou `AWS_DEFAULT_REGION` (padrão: `us-east-1` se não definida)
- Permissão IAM `s3:ListBucket` no bucket desejado

## Instalação

```bash
npm install
```

---

## tamanho-midias

Calcula o tamanho total em MB dos objetos em um prefixo S3, **somente** na storage class `STANDARD` (armazenamento padrão). Objetos em `STANDARD_IA`, `GLACIER`, `DEEP_ARCHIVE` e outras classes são ignorados.

### Uso

```bash
npm run tamanho-midias -- meu-bucket pasta/subpasta/
npm run tamanho-midias -- s3://meu-bucket/pasta/subpasta/
npm run tamanho-midias -- 's3://meu-bucket/pasta com espaços/'
```

- **bucket**: nome do bucket ou URI `s3://`
- **prefix**: caminho dentro do bucket (opcional; omitir lista todo o bucket)

### Exemplo de saída

```
Bucket: arquivos-clientes
Prefix: Clientes Ativos/
Objetos STANDARD: 6.397
Total: 5.561,25 MB
```

O valor `5.561,25 MB` usa formatação pt-BR (ponto = milhar, vírgula = decimal) e equivale a **~5,43 GiB** ou **~5,56 GB** decimais.

### Erros comuns

| Situação | Mensagem |
|----------|----------|
| Sem argumentos | Exibe uso e encerra com código 1 |
| Bucket inexistente | `Bucket não encontrado: …` |
| Sem permissão | `Sem permissão s3:ListBucket em …` |

---

## baixar-midias

Baixa os objetos em um prefixo S3, **somente** na storage class `STANDARD`, para a pasta local
`downloads/<fim-do-path>/`. Objetos em outras storage classes são ignorados.

### Uso

```bash
npm run baixar-midias -- meu-bucket pasta/subpasta/
npm run baixar-midias -- s3://meu-bucket/pasta/subpasta/
npm run baixar-midias -- 's3://meu-bucket/pasta com espaços/'
```

- **bucket**: nome do bucket ou URI `s3://`
- **prefix**: caminho dentro do bucket (obrigatório). O último segmento vira o nome da pasta destino.

### Exemplo de saída

```
Bucket: arquivos-clientes
Prefix: Clientes Ativos/
Destino: /home/.../aws-s3-files/downloads/Clientes Ativos
Objetos STANDARD: 6.397
Progresso: 6.350/6.397
Baixados: 6.397
Pulados (já existiam): 0
Falhados: 0
```

- Download **plano** (flat): todos os arquivos vão direto para `downloads/<pasta>/`, sem recriar subpastas do S3.
- Arquivos já baixados (mesmo nome e mesmo tamanho) são **pulados** — útil para retomar.
- Concorrência de até 10 downloads simultâneos. Cada arquivo é gravado como `.part` e renomeado ao concluir (evita
  arquivos parciais passarem como "já baixados").
- Colisões de nome (mesmo nome em subpastas diferentes do S3) fazem o último baixado prevalecer.

### Erros comuns

| Situação                     | Mensagem                                                              |
|------------------------------|-----------------------------------------------------------------------|
| Sem argumentos / sem prefixo | Exibe uso e encerra com código 1                                      |
| Bucket inexistente           | `Bucket não encontrado: …`                                            |
| Sem permissão de listagem    | `Sem permissão s3:ListBucket em …`                                    |
| Falha por objeto             | `falha: <key> -> <erro>` (não aborta o lote; exit 1 se houver falhas) |

---

## Especificação: `tamanho-midias`

### Contexto

Utilitário CLI local para estimar custo e uso de armazenamento somando tamanhos de mídias em um prefixo S3, excluindo objetos que já migraram para outras storage classes.

### Objetivo

Dado um bucket e um prefixo (path), exibir:

- quantidade de objetos na storage class `STANDARD`
- tamanho total somado em MB

### Arquitetura

```mermaid
flowchart LR
  CLI[CLI_args] --> Parse[parseInput]
  Parse --> List[ListObjectsV2_paginado]
  List --> Filter[filtrar_STANDARD]
  Filter --> Sum[somar_Size_bytes]
  Sum --> Out[exibir_MB]
  AWS[(S3_Bucket)] --> List
```

**Stack:** Node.js + AWS SDK v3 (`@aws-sdk/client-s3`), com paginação nativa via `paginateListObjectsV2`.

### Entrada

Dois formatos equivalentes:

| Formato | Exemplo |
|---------|---------|
| bucket + prefix | `npm run tamanho-midias -- meu-bucket pasta/subpasta/` |
| URI S3 | `npm run tamanho-midias -- s3://meu-bucket/pasta/subpasta/` |

- Credenciais resolvidas pela cadeia padrão do SDK (env, profile, IAM role)
- Prefix vazio lista todo o bucket (comportamento normal do S3)
- Prefixos com espaços devem ser passados entre aspas

### Regra de filtro — armazenamento padrão

**Incluir** objeto quando `StorageClass` for:

- ausente na resposta (default AWS = `STANDARD`)
- explicitamente `STANDARD`

**Excluir** qualquer outra classe: `STANDARD_IA`, `ONEZONE_IA`, `GLACIER`, `DEEP_ARCHIVE`, `INTELLIGENT_TIERING`, etc.

**Ignorar** chaves que representam pastas (terminam em `/`).

Implementação em [`scripts/tamanho-midias.js`](scripts/tamanho-midias.js):

```javascript
function isStandardStorage(object) {
  return !object.StorageClass || object.StorageClass === 'STANDARD';
}
```

### Saída

| Campo | Descrição |
|-------|-----------|
| `Bucket` | Nome do bucket consultado |
| `Prefix` | Prefixo informado ou `(raiz)` |
| `Objetos STANDARD` | Contagem de objetos filtrados |
| `Total` | Soma em MB (MiB binário) |

- MB = `bytes / (1024 × 1024)`, 2 casas decimais, locale `pt-BR`
- Exit code `0` em sucesso, `1` em erro de argumentos, credenciais ou S3

### Estrutura do projeto

```
aws-s3-files/
├── package.json
├── .gitignore
├── README.md
└── scripts/
    └── tamanho-midias.js
```

### Componentes

| Função | Responsabilidade |
|--------|------------------|
| `parseArgs(argv)` | Extrai `bucket` e `prefix` de argumentos CLI ou URI `s3://` |
| `isStandardStorage(obj)` | Verifica se o objeto está na storage class padrão |
| `sumStandardBytes(s3, bucket, prefix)` | Pagina `ListObjectsV2` e acumula bytes filtrados |
| `main()` | Orquestra execução e imprime resultado |

### Tratamento de erros

| Situação | Comportamento |
|----------|---------------|
| Sem argumentos | Mensagem de uso + exit 1 |
| `NoSuchBucket` | `Bucket não encontrado: …` |
| `AccessDenied` | `Sem permissão s3:ListBucket em …` |
| Outros erros S3 | Mensagem original do SDK |

**Permissão IAM mínima:** `s3:ListBucket` no bucket (com condição de prefix, se aplicável).

### Fora de escopo

- Uploads multipart em andamento (não aparecem no list)
- Versões antigas de objetos (`ListObjectVersions`)
- Paralelismo / workers
- Saída JSON ou CSV
- Filtro por extensão de arquivo

### Abordagens consideradas

| Abordagem | Prós | Contras |
|-----------|------|---------|
| **Node + AWS SDK v3** (adotada) | Controle fino sobre `StorageClass`, paginação, fácil de estender | Dependência `@aws-sdk/client-s3` |
| Wrapper do AWS CLI | Sem código de paginação | Parsing frágil, exige `aws` instalado |
| S3 Inventory / Athena | Escala para bilhões de objetos | Overkill; requer setup prévio no bucket |

---

## Especificação: `baixar-midias`

### Contexto

Utilitário CLI local para baixar mídias em armazenamento padrão (`STANDARD`) de um prefixo S3 para o disco, em formato
flat. Complementa o `tamanho-midias` (que apenas soma tamanhos).

### Objetivo

Dado um bucket e um prefixo (obrigatório), baixar todos os objetos `STANDARD` para `downloads/<fim-do-path>/`.

### Arquitetura

```mermaid
flowchart LR
  CLI[CLI args] --> Parse[parseArgs reutilizado]
  Parse -->|valida prefixo| Folder[nome pasta = fim do path]
  Folder --> List[ListObjectsV2 paginado]
  List --> Filter[filtrar STANDARD reutilizado]
  Filter --> Pool[pool de 10 downloads]
  Pool --> Get[GetObject por arquivo]
  Get --> Skip{existe com mesmo tamanho?}
  Skip -->|sim| SkipOut[pula]
  Skip -->|não| Part[.part + rename]
  Part --> Out[resumo final]
  AWS[(S3 Bucket)] --> List
  AWS --> Get
```

**Stack:** Node.js + AWS SDK v3 (`@aws-sdk/client-s3`), streams nativos (`node:stream/promises`).

### Entrada

Mesmos formatos do `tamanho-midias`:

| Formato         | Exemplo                                                    |
|-----------------|------------------------------------------------------------|
| bucket + prefix | `npm run baixar-midias -- meu-bucket pasta/subpasta/`      |
| URI S3          | `npm run baixar-midias -- s3://meu-bucket/pasta/subpasta/` |

- Prefixo **obrigatório** (sem prefixo não há "fim do path" para nomear a pasta).
- Nome da pasta destino = último segmento não-vazio do prefixo. Ex.: `pasta/subpasta/` → `downloads/subpasta/`.

### Regras

- **Incluir** somente objetos `STANDARD` (regra reutilizada de `tamanho-midias`).
- **Ignorar** chaves que representam pastas (terminam em `/`).
- **Flat:** todos os arquivos vão direto para a pasta destino, sem recriar a hierarquia do S3.
- **Pular** se `<destino>/<nome>` já existe com o mesmo `Size` do objeto S3.
- **Atomicidade simples:** grava em `<nome>.part` e renomeia ao concluir; em caso de falha, o `.part` é removido.

### Componentes

| Função                                        | Responsabilidade                                            |
|-----------------------------------------------|-------------------------------------------------------------|
| `parseArgs(argv)` *(reutilizada)*             | Extrai `bucket` e `prefix` de args ou URI `s3://`           |
| `isStandardStorage(obj)` *(reutilizada)*      | Verifica storage class padrão                               |
| `folderNameFromPrefix(prefix)`                | Extrai último segmento do prefixo para nome da pasta        |
| `listStandardObjects(s3, bucket, prefix)`     | Pagina `ListObjectsV2` e filtra STANDARD                    |
| `downloadOne(s3, bucket, key, size, destDir)` | Baixa 1 arquivo (`.part` → rename), pula se já existe igual |
| `runPool(items, limit, worker, onProgress)`   | Executa worker com concorrência limitada                    |
| `main()`                                      | Orquestra, exibe progresso e resumo                         |

Implementação em [`scripts/baixar-midias.js`](scripts/baixar-midias.js). Reusa `parseArgs` e `isStandardStorage` de [
`scripts/tamanho-midias.js`](scripts/tamanho-midias.js).

### Saída

| Campo                               | Descrição                       |
|-------------------------------------|---------------------------------|
| `Bucket` / `Prefix` / `Destino`     | Cabeçalho da execução           |
| `Objetos STANDARD`                  | Total a baixar                  |
| `Progresso`                         | `done/total` a cada 50 arquivos |
| `Baixados` / `Pulados` / `Falhados` | Resumo final                    |
| `falha: <key> -> <erro>`            | Por objeto que falhou           |

- Exit code `0` em sucesso, `1` se houver falhas individuais ou erro de listagem.

### Tratamento de erros

| Situação                  | Comportamento                              |
|---------------------------|--------------------------------------------|
| Sem args / sem bucket     | Mensagem de uso + exit 1                   |
| Sem prefixo               | Mensagem de uso + exit 1                   |
| `NoSuchBucket`            | `Bucket não encontrado: …`                 |
| `AccessDenied` (listagem) | `Sem permissão s3:ListBucket em …`         |
| Falha por objeto          | Logada, não aborta o lote; exit 1 ao final |

**Permissões IAM mínimas:** `s3:ListBucket` + `s3:GetObject` no bucket/prefixo.

### Fora de escopo

- Recriar hierarquia de subpastas do S3 (download é flat)
- Download multipart paralelo por arquivo
- Retry com backoff sofisticado
- Filtros por extensão
- Saída JSON/CSV

### Abordagens consideradas

| Abordagem                                                       | Prós                                                                                      | Contras                                                                 |
|-----------------------------------------------------------------|-------------------------------------------------------------------------------------------|-------------------------------------------------------------------------|
| **Reusar `parseArgs`/`isStandardStorage` via import** (adotada) | Zero duplicação, zero alteração no `tamanho-midias.js` (já exporta e tem guarda `isMain`) | Importar de um script com nome semântico diferente é levemente estranho |
| Extrair `scripts/lib/s3-utils.js`                               | Mais limpo semanticamente                                                                 | Toca no script existente por ganho pequeno (2 scripts)                  |
| Wrapper do AWS CLI                                              | Sem código de paginação                                                                   | Sem filtro por storage class, parsing frágil, exige `aws` instalado     |
