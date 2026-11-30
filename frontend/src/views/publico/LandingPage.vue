<template>
  <div>
    <header class="cabecalho">
            <RouterLink class="marca" to="/">Gestão e Indicadores</RouterLink>

            <nav class="navegacao" aria-label="Navegação principal">
                <a href="#inicio">Início</a>
                <a href="#como-funciona">Como Funciona</a>
                <a href="#sobre">Sobre</a>
            </nav>

            <div class="cabecalho__acoes">
                <RouterLink class="link-entrar" to="/login">Entrar</RouterLink>
                <RouterLink class="botao botao--cabecalho" to="/cadastro">Cadastre sua conta</RouterLink>
            </div>
        </header>

        <main>
            <section class="inicio" id="inicio">
                <div class="inicio__texto">
                    <span class="etiqueta">MÓDULO 17 · SESFA</span>
                    <h1>Reúna os dados.<br>Acompanhe as metas.<br><span>Transforme dados em decisões.</span></h1>
                    <p>
                        O Módulo 17 reúne os dados da SESFA em um único ambiente,
                        com indicadores claros para acompanhar resultados e metas
                        e perceber quando algo foge do esperado.
                    </p>

                    <div class="inicio__acoes">
                        <RouterLink class="botao" to="/login">Ver indicadores</RouterLink>
                        <a class="botao botao--secundario" href="#sobre">Conhecer o projeto</a>
                    </div>
                </div>

                <div class="inicio__imagem imagem-reservada"
                     role="img"
                     aria-label="Imagem ilustrativa do projeto">
                </div>
            </section>

            <section class="secao etapas" id="como-funciona">
                <div class="secao__cabecalho">
                    <span class="etiqueta">COMO FUNCIONA</span>
                    <h2>Simples, claro e organizado</h2>
                    <p>Em 4 etapas, transformamos os dados da rotina da SESFA em informação útil para a gestão.</p>
                </div>

                <div class="etapas__lista">
                    <article class="etapa">
                        <span class="etapa__numero">01</span>
                        <h3>Levantamento</h3>
                        <p>Conversamos com os envolvidos para entender processos e dificuldades.</p>
                    </article>

                    <article class="etapa">
                        <span class="etapa__numero">02</span>
                        <h3>Indicadores</h3>
                        <p>Os dados viram indicadores e gráficos, com acompanhamento de metas.</p>
                    </article>

                    <article class="etapa">
                        <span class="etapa__numero">03</span>
                        <h3>Organização</h3>
                        <p>Os dados da rotina são reunidos em um único ambiente, de forma organizada.</p>
                    </article>

                    <article class="etapa">
                        <span class="etapa__numero">04</span>
                        <h3>Decisão</h3>
                        <p>Os responsáveis identificam desvios e definem as ações necessárias.</p>
                    </article>
                </div>
            </section>

            <section class="secao sobre" id="sobre">
                <div class="sobre__imagem imagem-reservada"
                     role="img"
                     aria-label="Imagem relacionada à gestão">
                </div>

                <div class="sobre__texto">
                    <span class="etiqueta">SOBRE O MÓDULO</span>
                    <h2>Dados que viram decisões melhores.</h2>
                    <p>
                        A SESFA já produz muitas informações na rotina. Analisadas
                        separadamente, elas dificultam a visão do todo.
                    </p>
                    <p>
                        O Módulo 17 reúne esses dados em um só lugar e os transforma
                        em indicadores, ajudando a acompanhar metas, identificar
                        problemas e definir as ações necessárias com mais clareza.
                    </p>
                </div>
            </section>

            <section class="secao publico">
                <div class="secao__cabecalho">
                    <span class="etiqueta">PARA QUEM É?</span>
                    <h2>Uma solução para quem faz a gestão acontecer</h2>
                    <p>
                        Seja no acompanhamento dos resultados ou no registro do dia a dia,
                        o módulo foi pensado para a rotina do SESFA.
                    </p>
                </div>

                <div class="publico__conteudo">
                    <div class="publico__item">
                        <span class="publico__simbolo">01</span>
                        <h3>Organizar informações</h3>
                        <p>Reunir dados importantes em um único ambiente.</p>
                    </div>

                    <div class="publico__item">
                        <span class="publico__simbolo">02</span>
                        <h3>Acompanhar resultados</h3>
                        <p>Visualizar indicadores e acompanhar metas com clareza.</p>
                    </div>

                    <div class="publico__item">
                        <span class="publico__simbolo">03</span>
                        <h3>Orientar decisões</h3>
                        <p>Identificar desvios e definir as ações necessárias.</p>
                    </div>
                </div>
            </section>

            <section class="chamada">
                <div class="chamada__texto">
                    <span class="etiqueta etiqueta--clara">MÓDULO 17</span>
                    <h2>Faça parte dessa transformação.</h2>
                    <p>
                        Reúna dados, acompanhe metas e decida com clareza.
                        Acesse o sistema e conheça o Módulo Gestão e Indicadores.
                    </p>
                </div>

                <div class="chamada__acoes">
                    <RouterLink class="botao botao--claro" to="/cadastro">Criar conta</RouterLink>
                    <RouterLink class="botao botao--transparente" to="/login">Acessar minha conta</RouterLink>
                </div>
            </section>
        </main>

        <footer class="rodape">
            <RouterLink class="marca marca--rodape" to="/">Gestão e Indicadores</RouterLink>
            <p>Módulo 17 · SESFA</p>
        </footer>
  </div>
</template>
