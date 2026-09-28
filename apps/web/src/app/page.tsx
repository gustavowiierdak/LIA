import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Check, CheckCheck, ChevronDown, CircleDollarSign, MessageSquare, Newspaper, SunMedium, UserRound } from "lucide-react";
import { FeatureDemo, LandingHeader, ReminderDemo } from "@/components/landing/landing-interactions";
import styles from "@/components/landing/landing.module.css";
import { LandingMotion } from "@/components/landing/landing-motion";

const description = "Sua assistente pessoal com IA no Telegram. Organize compromissos, tarefas e lembretes por texto ou áudio, com uma memória só sua.";
export const metadata: Metadata = {
  title: "LIA — Sua vida organizada em uma conversa.", description,
  openGraph: { title: "LIA — Sua assistente pessoal no Telegram", description, type: "website", locale: "pt_BR", siteName: "LIA" },
  twitter: { card: "summary", title: "LIA — Sua vida organizada em uma conversa.", description },
};
const steps = [
  { title: "Crie sua conta", text: "Um cadastro simples para ter seu próprio espaço. Sua agenda, tarefas e preferências ficam ligadas a você." },
  { title: "Ative sua assinatura", text: "Confira o plano e conclua o pagamento. Assim que ele for confirmado, o acesso à sua assistente é liberado." },
  { title: "Abra o Telegram", text: "Toque no link de ativação e em Iniciar no bot. Pronto: é só conversar com a LIA para organizar seu dia." },
];
const questions = [
  { question: "Preciso instalar outro aplicativo?", answer: "Se você já usa o Telegram, não precisa instalar um aplicativo da LIA. A conversa acontece no bot, e seu painel de organização abre pelo navegador." },
  { question: "A LIA funciona no WhatsApp?", answer: "Para novos clientes, o acesso é pelo Telegram. Você não precisa informar ou vincular um número de WhatsApp no cadastro." },
  { question: "Preciso conectar um calendário?", answer: "Não. A LIA tem sua própria agenda. Seus compromissos, tarefas e lembretes ficam no sistema, sem depender de Google Agenda, Outlook ou outro calendário externo." },
  { question: "Como funciona a assinatura?", answer: "São dois planos mensais: Plus por R$ 19,90/mês e Top por R$ 29,90/mês. Você cria sua conta no site e, quando as assinaturas estiverem disponíveis, confere as condições do plano e paga pela Stripe. O bot é liberado após a confirmação do pagamento. Não há teste gratuito automático." },
  { question: "A LIA lembra das nossas conversas?", answer: "A LIA usa o histórico e as preferências da sua conta para dar continuidade às conversas. Sua memória fica separada da de outros clientes. Você também pode pedir à assistente para apagar a memória." },
];

export default function LandingPage() {
  return <LandingMotion><div className={styles.landing}>
    <a className={styles.skipLink} href="#conteudo">Pular para o conteúdo</a>
    <LandingHeader />
    <main id="conteudo">
      <section className={`${styles.container} ${styles.hero}`} aria-labelledby="hero-title">
        <div className={styles.heroLead}>
          <div className={styles.heroCopy}>
            <h1 id="hero-title">Sua vida<br /><span>organizada em uma <em className={styles.heroAccent}>conversa<svg viewBox="0 0 200 20" fill="none" aria-hidden="true"><path d="M4 15C55 2 135 1 196 11" stroke="currentColor" strokeWidth="6" strokeLinecap="round" /></svg></em>.</span></h1>
            <p>Sua assistente pessoal com IA no Telegram. Tarefas, agenda e lembretes em uma conversa.</p>
            <div className={styles.heroActions}><Link className={styles.primaryButton} href="/app/register">Começar com a LIA <ArrowRight size={20} aria-hidden="true" /></Link><a className={styles.textLink} href="#como-funciona">Veja como funciona</a></div>
            <span className={styles.heroNote}>Texto ou áudio. Do seu jeito.</span>
          </div>
          <div className={styles.heroVisual} aria-hidden="true">
            <span className={styles.heroOrbit} />
            <Image className={styles.heroObject} src="/landing/lia-organizer-orbit.png" alt="" width={1536} height={1024} priority />
            <p>Mais organização para o que realmente importa.</p>
          </div>
        </div>
        <ReminderDemo />
      </section>
      <div className={styles.marquee} aria-hidden="true"><div><span>AGENDA</span><i>•</i><span>LEMBRETES</span><i>•</i><span>BRIEFINGS</span><i>•</i><span>MEMÓRIA</span><i>•</i><span>AGENDA</span><i>•</i><span>LEMBRETES</span><i>•</i><span>BRIEFINGS</span><i>•</i><span>MEMÓRIA</span><i>•</i></div></div>
      <section id="como-funciona" className={`${styles.container} ${styles.howSection}`} aria-labelledby="how-title">
        <div data-reveal className={styles.sectionIntro}><h2 id="how-title">Você fala.<br />A LIA organiza.</h2><p>Do primeiro compromisso à última tarefa do dia, tudo começa com uma mensagem.</p></div>
        <ol className={styles.steps}>{steps.map((step, index) => <li data-reveal key={step.title}><span className={styles.stepNumber} aria-hidden="true">0{index + 1}</span><h3>{step.title}</h3><p>{step.text}</p></li>)}</ol>
      </section>
      <FeatureDemo />
      <section id="briefings" className={`${styles.container} ${styles.intelligenceSection}`} aria-labelledby="briefings-title">
        <div data-reveal className={styles.intelligenceIntro}>
          <h2 id="briefings-title">Você pede uma vez.<br /><span>A LIA acompanha todos os dias.</span></h2>
          <p>Notícias, dólar e o contexto do seu dia chegam no Telegram, no horário que você escolher e com as fontes consultadas.</p>
        </div>
        <div className={styles.intelligenceExperience}>
          <div className={styles.commandRail} aria-label="Exemplos do que pedir à LIA">
            <article data-reveal><span><Newspaper aria-hidden="true" /></span><div><small>NOTÍCIAS PERSONALIZADAS</small><p>“Todos os dias às 8h, me conte as principais notícias sobre economia.”</p></div></article>
            <article data-reveal><span><CircleDollarSign aria-hidden="true" /></span><div><small>COTAÇÃO DO DÓLAR</small><p>“De segunda a sexta às 8h, me envie a cotação oficial do dólar.”</p></div></article>
            <article data-reveal><span><SunMedium aria-hidden="true" /></span><div><small>BRIEFING MATINAL</small><p>“Toda manhã, resuma minha agenda, prioridades, dólar e notícias.”</p></div></article>
          </div>
          <div data-reveal className={styles.briefingPhone} aria-label="Exemplo ilustrativo de briefing no Telegram">
            <div className={styles.chatHeader}><div className={styles.briefingAvatar}>L</div><div><strong>LIA</strong><span>sua assistente no Telegram</span></div><i aria-label="online" /></div>
            <div className={styles.briefingChat}>
              <div className={styles.briefingRequest}>Todos os dias às 8h, me envie meu briefing completo.<span>07:42 <CheckCheck size={14} aria-hidden="true" /></span></div>
              <div className={styles.briefingReply}><strong>✨ Acompanhamento ativado!</strong><p>Seu briefing chega todos os dias às <b>08:00</b>.</p></div>
              <div className={styles.briefingDivider}>HOJE, 08:00</div>
              <div className={styles.briefingMessage}><strong>☀️ Bom dia! Este é o seu briefing</strong><p><b>Agenda</b><br />09:30 — Consulta médica<br />15:00 — Reunião com a equipe</p><p><b>Dólar</b><br />Cotação PTAX e data de referência</p><p><b>Notícias em destaque</b><br />Um resumo curto, relevante e com fontes.</p></div>
            </div>
            <small className={styles.briefingDisclaimer}>Exemplo ilustrativo. As informações são atualizadas no momento do envio.</small>
          </div>
        </div>
      </section>
      <section data-reveal className={`${styles.container} ${styles.everyday}`} aria-label="Organização que cabe na vida real">
        <div className={styles.benefits}><article><MessageSquare aria-hidden="true" /><div><h3>Fale por texto. Ou só mande um áudio.</h3><p>Peça do seu jeito. A LIA transforma a conversa em organização.</p></div></article><article><UserRound aria-hidden="true" /><div><h3>Seu contexto não começa do zero.</h3><p>Preferências e histórico ficam ligados à sua conta, separados dos outros usuários.</p></div></article></div>
      </section>
      <section id="assinatura" className={styles.subscription} aria-labelledby="subscription-title"><div className={styles.container}>
        <div data-reveal className={styles.pricingIntro}><h2 id="subscription-title">Seu dia mais leve.<br />Seu plano também.</h2><p>Agenda, tarefas, lembretes, memória pessoal e briefings inteligentes em uma só assistente.</p></div>
        <div className={styles.subscriptionActions}>
          <div className={styles.plans} aria-label="Planos mensais">
            <article data-reveal className={styles.plan}><h3>Plus</h3><div className={styles.price}><span>R$</span><strong>19,90</strong></div><span className={styles.billingPeriod}>por mês</span></article>
            <article data-reveal className={`${styles.plan} ${styles.topPlan}`}><h3>Top</h3><div className={styles.price}><span>R$</span><strong>29,90</strong></div><span className={styles.billingPeriod}>por mês</span></article>
          </div>
          <ul>{["Converse pelo Telegram", "Acompanhe tudo no painel web", "Ative após a confirmação do pagamento"].map((item) => <li key={item}><span><Check size={18} aria-hidden="true" /></span>{item}</li>)}</ul><Link className={styles.primaryButton} href="/app/register">Criar minha conta <ArrowRight size={20} aria-hidden="true" /></Link><small>Cobrança mensal. Assinaturas em preparação; a contratação ainda não está disponível.</small>
        </div>
      </div></section>
      <section id="duvidas" className={`${styles.container} ${styles.faq}`} aria-labelledby="faq-title"><div><h2 id="faq-title">Uma conversa<br />antes de começar.</h2></div><div className={styles.questions}>{questions.map((item) => <details key={item.question} name="lia-faq"><summary>{item.question}<ChevronDown size={19} aria-hidden="true" /></summary><p>{item.answer}</p></details>)}</div></section>
    </main>
    <footer className={styles.footer}><div className={styles.container}><Link href="/" aria-label="LIA — início" className={styles.footerWordmark}>LIA</Link><p>Mais leveza<br />para o seu dia.</p><div><Link className={styles.textLink} href="/app/login">Entrar</Link><Link className={styles.footerButton} href="/app/register">Criar conta <ArrowRight size={16} aria-hidden="true" /></Link></div></div></footer>
  </div></LandingMotion>;
}
