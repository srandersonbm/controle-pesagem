// Lógica da aba "Pesagem": cadastro rápido dos animais, cálculo das estatísticas
// do lote, exportação para Excel e envio direto da mensagem pelo WhatsApp.
// Tudo fica salvo no localStorage do navegador (sem banco de dados / sem servidor).

(function () {
  const STORAGE_KEY = 'pesagem_em_andamento_v1';
  let animais = []; // { numero, peso, doente }

  const els = {
    cliente: document.getElementById('cliente'),
    produto: document.getElementById('produto'),
    data: document.getElementById('dataPesagem'),
    lote: document.getElementById('nomeLote'),
    custo: document.getElementById('custoDiario'),
    whatsapp: document.getElementById('whatsappNumero'),
    pesoInput: document.getElementById('pesoInput'),
    doenteInput: document.getElementById('doenteInput'),
    btnAdicionar: document.getElementById('btnAdicionar'),
    tbody: document.querySelector('#tabelaAnimais tbody'),
    statQuantidade: document.getElementById('statQuantidade'),
    statPesoTotal: document.getElementById('statPesoTotal'),
    statPesoMedio: document.getElementById('statPesoMedio'),
    statArroba: document.getElementById('statArroba'),
    statDoentes: document.getElementById('statDoentes'),
    btnExportar: document.getElementById('btnExportarExcel'),
    btnWhatsapp: document.getElementById('btnEnviarWhatsapp'),
    btnNovo: document.getElementById('btnNovoLote'),
  };

  const camposCabecalho = [els.cliente, els.produto, els.data, els.lote, els.custo, els.whatsapp];

  // ---------- persistência local ----------
  function salvar() {
    const estado = {
      cliente: els.cliente.value,
      produto: els.produto.value,
      data: els.data.value,
      lote: els.lote.value,
      custo: els.custo.value,
      whatsapp: els.whatsapp.value,
      animais
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(estado));
  }

  function carregar() {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    try {
      const estado = JSON.parse(raw);
      els.cliente.value = estado.cliente || '';
      els.produto.value = estado.produto || '';
      els.data.value = estado.data || '';
      els.lote.value = estado.lote || '';
      els.custo.value = estado.custo || '';
      els.whatsapp.value = estado.whatsapp || '';
      animais = Array.isArray(estado.animais) ? estado.animais : [];
    } catch (e) { /* dado inválido, ignora */ }
  }

  // ---------- animais ----------
  function proximoNumero() {
    return animais.length ? animais[animais.length - 1].numero + 1 : 1;
  }

  function adicionarAnimal() {
    const peso = parseFloat(String(els.pesoInput.value).replace(',', '.'));
    if (!peso || peso <= 0) {
      els.pesoInput.focus();
      return;
    }
    animais.push({ numero: proximoNumero(), peso, doente: els.doenteInput.checked });
    els.pesoInput.value = '';
    els.doenteInput.checked = false;
    renderTabela();
    atualizarStats();
    salvar();
    els.pesoInput.focus();
  }

  function removerAnimal(index) {
    animais.splice(index, 1);
    animais.forEach((a, i) => { a.numero = i + 1; }); // renumera 1..N
    renderTabela();
    atualizarStats();
    salvar();
  }

  function renderTabela() {
    els.tbody.innerHTML = '';
    if (!animais.length) {
      els.tbody.innerHTML = '<tr><td colspan="4" class="hint">Nenhum animal pesado ainda.</td></tr>';
      return;
    }
    const frag = document.createDocumentFragment();
    animais.forEach((a, i) => {
      const tr = document.createElement('tr');
      if (a.doente) tr.classList.add('linha-doente');
      tr.innerHTML = `
        <td>${String(a.numero).padStart(2, '0')}</td>
        <td><input type="number" class="input-peso-edit" data-idx="${i}" value="${a.peso}" step="0.1" min="0"></td>
        <td><input type="checkbox" class="check-doente-edit" data-idx="${i}" ${a.doente ? 'checked' : ''}></td>
        <td><button class="btn-remover" data-idx="${i}" title="Remover este animal">✕ remover</button></td>
      `;
      frag.appendChild(tr);
    });
    els.tbody.appendChild(frag);

    els.tbody.querySelectorAll('.input-peso-edit').forEach(inp => {
      inp.addEventListener('change', e => {
        const idx = +e.target.dataset.idx;
        const v = parseFloat(String(e.target.value).replace(',', '.'));
        if (v > 0) { animais[idx].peso = v; atualizarStats(); salvar(); }
      });
    });
    els.tbody.querySelectorAll('.check-doente-edit').forEach(chk => {
      chk.addEventListener('change', e => {
        const idx = +e.target.dataset.idx;
        animais[idx].doente = e.target.checked;
        renderTabela();
        atualizarStats();
        salvar();
      });
    });
    els.tbody.querySelectorAll('.btn-remover').forEach(btn => {
      btn.addEventListener('click', e => removerAnimal(+e.target.dataset.idx));
    });
  }

  // ---------- estatísticas ----------
  function calcularStats() {
    const quantidade = animais.length;
    const pesoTotal = animais.reduce((s, a) => s + a.peso, 0);
    const pesoMedio = quantidade ? pesoTotal / quantidade : 0;
    const arrobaMedia = arrobas(pesoMedio);
    const doentes = animais.filter(a => a.doente).length;
    return { quantidade, pesoTotal, pesoMedio, arrobaMedia, doentes };
  }

  function atualizarStats() {
    const s = calcularStats();
    els.statQuantidade.textContent = fmtInt(s.quantidade);
    els.statPesoTotal.textContent = `${fmtNum(s.pesoTotal, 0)} Kg`;
    els.statPesoMedio.textContent = `${fmtNum(s.pesoMedio)} Kg`;
    els.statArroba.textContent = `${fmtNum(s.arrobaMedia)} @`;
    els.statDoentes.textContent = fmtInt(s.doentes);
  }

  // ---------- WhatsApp ----------
  function gerarMensagemWhatsapp() {
    const s = calcularStats();
    const cliente = els.cliente.value.trim() || 'Cliente';
    const produto = els.produto.value.trim();
    const data = fmtDateBR(els.data.value);
    const lote = els.lote.value.trim() || 'Lote';

    let msg = `*${cliente}${produto ? ' - ' + produto : ''}*\n`;
    msg += `📅 ${data} - ${lote}\n\n`;
    animais.forEach(a => {
      msg += `${String(a.numero).padStart(2, '0')} - ${fmtNum(a.peso, 0)}Kg${a.doente ? '*' : ''}\n`;
    });
    msg += `\n📊 *Resultado da pesagem do lote*\n`;
    msg += `• Quantidade de animais pesados: ${s.quantidade} animais\n`;
    msg += `• Peso total do lote: ${fmtNum(s.pesoTotal, 0)} Kg\n`;
    msg += `• Peso médio do lote: ${fmtNum(s.pesoMedio)} Kg\n`;
    msg += `• Média em @: ${fmtNum(s.arrobaMedia)} @ por animal\n`;
    if (s.doentes > 0) msg += `• Animais doentes (marcados com *): ${s.doentes}\n`;
    return msg;
  }

  function enviarWhatsapp() {
    if (!animais.length) { alert('Adicione ao menos um animal antes de enviar.'); return; }
    const msg = gerarMensagemWhatsapp();
    const numero = els.whatsapp.value.replace(/\D/g, '');
    const url = numero
      ? `https://wa.me/${numero}?text=${encodeURIComponent(msg)}`
      : `https://wa.me/?text=${encodeURIComponent(msg)}`;
    window.open(url, '_blank');
  }

  // ---------- Excel ----------
  function exportarExcel() {
    if (!animais.length) { alert('Adicione ao menos um animal antes de exportar.'); return; }
    const s = calcularStats();
    const cliente = els.cliente.value.trim();
    const produto = els.produto.value.trim();
    const data = els.data.value; // formato ISO "AAAA-MM-DD", facilita reimportação no dashboard
    const lote = els.lote.value.trim();
    const custoDiario = parseFloat(els.custo.value);

    const resumo = [
      ['Cliente', cliente],
      ['Produto', produto],
      ['Data', data],
      ['Lote', lote],
      ['Custo diário por animal (R$)', isNaN(custoDiario) ? '' : custoDiario],
      ['Quantidade de animais', s.quantidade],
      ['Peso total (Kg)', Number(s.pesoTotal.toFixed(2))],
      ['Peso médio (Kg)', Number(s.pesoMedio.toFixed(2))],
      ['Média em @', Number(s.arrobaMedia.toFixed(2))],
      ['Animais doentes', s.doentes],
    ];
    const wsResumo = XLSX.utils.aoa_to_sheet(resumo);
    wsResumo['!cols'] = [{ wch: 30 }, { wch: 20 }];

    const animaisRows = [['Número', 'Peso (Kg)', 'Doente']];
    animais.forEach(a => animaisRows.push([a.numero, a.peso, a.doente ? 'Sim' : 'Não']));
    const wsAnimais = XLSX.utils.aoa_to_sheet(animaisRows);
    wsAnimais['!cols'] = [{ wch: 10 }, { wch: 12 }, { wch: 10 }];

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, wsResumo, 'Resumo');
    XLSX.utils.book_append_sheet(wb, wsAnimais, 'Animais');

    const nomeArquivo = `Pesagem_${cliente || 'cliente'}_${lote || 'lote'}_${data || 'sem-data'}`
      .replace(/[\\/:*?"<>|]/g, '_') + '.xlsx';
    XLSX.writeFile(wb, nomeArquivo);
  }

  // ---------- novo lote ----------
  function novoLote() {
    if (animais.length && !confirm('Deseja iniciar um novo lote? Os dados atuais não exportados serão apagados.')) return;
    animais = [];
    camposCabecalho.forEach(el => { el.value = ''; });
    renderTabela();
    atualizarStats();
    localStorage.removeItem(STORAGE_KEY);
    els.pesoInput.focus();
  }

  // ---------- listeners ----------
  els.btnAdicionar.addEventListener('click', adicionarAnimal);
  els.pesoInput.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); adicionarAnimal(); }
  });
  camposCabecalho.forEach(el => el.addEventListener('input', salvar));
  els.btnExportar.addEventListener('click', exportarExcel);
  els.btnWhatsapp.addEventListener('click', enviarWhatsapp);
  els.btnNovo.addEventListener('click', novoLote);

  // ---------- inicialização ----------
  carregar();
  renderTabela();
  atualizarStats();
  els.pesoInput.focus();
})();
