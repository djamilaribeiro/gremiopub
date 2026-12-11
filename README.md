# Grêmio Djamila Ribeiro · site público

Site público do Grêmio Djamila Ribeiro (IFMG Itabirito), estático, publicado pelo GitHub Pages.

- `index.html` é a página (antes `publico.html`).
- `config.js` tem a URL e a chave anon do Supabase (a mesma do painel interno; é pública por desenho, os dados são protegidos pelas regras RLS).
- Fotos em `img/`.
- `sw.js` guarda fontes e fotos no celular para a segunda visita abrir rápido (páginas, CSS e JS sempre vêm da internet primeiro). Só liga no site publicado (https), não no computador local.
- Fotos novas: até uns 1000 px no lado maior e JPG qualidade ~80 (ou WebP). A foto do topo tem versões de 720, 900 e 1200 px (veja o comentário no `index.html`).
- O fundo 3D (favo e ondas) está em `fundo.js` e roda numa linha separada do navegador (Worker), para nunca travar rolagem nem cliques. `efeitos.js` só manda ponteiro e rolagem para ele; em navegador sem suporte, carrega o mesmo `fundo.js` na página.
