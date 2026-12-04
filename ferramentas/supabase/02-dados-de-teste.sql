-- =====================================================================
-- GUIA DE SWING · CLASSIFICADOS · 6 anúncios de teste (fictícios)
-- Rode DEPOIS do 01-criar-tabelas.sql. Eles já entram como "ativo".
-- Para apagar todos os de teste antes de lançar:
--   delete from public.classificados where codigo_hash = 'seed';
-- =====================================================================
insert into public.classificados (created_at, expires_at, status, titulo, categoria, perfil, estado, cidade, bairro, descricao, contato_tipo, contato_valor, codigo_hash) values
(now() - interval '2 hours', now() + interval '29 days', 'ativo',
 'Casal procura outros casais para conversar e conhecer', 'Casais Procuram', 'Casal Ele/Ela', 'SP', 'São Paulo', 'Pinheiros',
 E'Somos um casal na faixa dos 35 anos, iniciantes no meio liberal. Buscamos outros casais para um primeiro papo descontraído, sem pressa e com muito respeito. Preferimos conversar antes de qualquer encontro.', 'Telegram', 'casal_exemplo_sp', 'seed'),
(now() - interval '1 day', now() + interval '28 days', 'ativo',
 'Single feminina curiosa procura casais para ir a uma casa', 'Singles Procuram', 'Single Feminina', 'RJ', 'Rio de Janeiro', 'Barra da Tijuca',
 E'Tenho 32 anos e curiosidade em conhecer uma casa de swing acompanhada de um casal de confiança. Prefiro ir a um local conhecido, em grupo, e combinar tudo antes. Respeito é o mais importante.', 'Instagram', 'exemplo_single_rj', 'seed'),
(now() - interval '3 days', now() + interval '26 days', 'ativo',
 'Festa privada para casais em Campinas: lista aberta', 'Festas & Eventos', 'Organizador / Empresa', 'SP', 'Campinas', 'Cambuí',
 E'Festa temática para casais, com dress code, DJ e ambiente reservado. Entrada somente para maiores de 18 anos, com documento. Vagas limitadas: chame para saber a data e as regras da casa.', 'WhatsApp', '19900000001', 'seed'),
(now() - interval '5 days', now() + interval '24 days', 'ativo',
 'Casal ela/ela procura amizades no meio liberal', 'Casais Procuram', 'Casal Ela/Ela', 'MG', 'Belo Horizonte', 'Savassi',
 E'Somos um casal de mulheres, juntas há 4 anos, querendo conhecer pessoas e casais com a mesma mentalidade aberta. Conversa primeiro, encontro depois, sempre em lugar público e com consentimento.', 'Telegram', 'casal_exemplo_bh', 'seed'),
(now() - interval '6 days', now() + interval '23 days', 'ativo',
 'Fotógrafo de eventos liberais, sem nudez e com discrição', 'Serviços & Produtos', 'Organizador / Empresa', 'SP', 'São Paulo', 'Vila Mariana',
 E'Faço cobertura de festas e eventos para organizadores e casas, com foco em decoração, atrações e ambiente. Não fotografo pessoas sem autorização. Portfólio e orçamento sob consulta.', 'E-mail', 'exemplo@exemplo.com', 'seed'),
(now() - interval '9 days', now() + interval '20 days', 'ativo',
 'Single masculino procura casais para conhecer com calma', 'Singles Procuram', 'Single Masculino', 'RJ', 'Niterói', null,
 E'Tenho 38 anos, educado e discreto. Gostaria de conhecer casais para conversar, entender o que cada um busca e, se houver afinidade, ir juntos a uma casa. Respeito os limites e o ritmo de cada pessoa.', 'Instagram', 'exemplo_single_nit', 'seed');
