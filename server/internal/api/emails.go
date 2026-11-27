package api

import (
	"html"
	"log"
	"strings"

	"aosdirectory/internal/mail"
)

// The e-mails of the directory, in English and in Arabic: a subject, a few
// plain lines, a link when there is one. Nothing else.

type mailKind string

const (
	mailConfirm      mailKind = "confirm"
	mailReset        mailKind = "reset"
	mailValidated    mailKind = "validated"
	mailRefused      mailKind = "refused"
	mailClosed       mailKind = "closed"
	mailKeyActive    mailKind = "key-active"
	mailKeyClosed    mailKind = "key-closed"
	mailKeyRevoked   mailKind = "key-revoked"
	mailKeyDeposited mailKind = "key-deposited"
)

type mailText struct {
	subject string
	// lines of the message; {name} is replaced by a value, and a line whose value is empty is left out
	lines []string
}

var mailTexts = map[string]map[mailKind]mailText{
	"en": {
		mailConfirm:      {"Confirm your address", []string{"Open this link to confirm your address and open the account of your organisation in the key directory of Algeria Open Standard.", "{link}", "The link is good for 48 hours. If you asked for nothing, ignore this message."}},
		mailReset:        {"New password", []string{"Open this link to choose a new password.", "{link}", "The link is good for one hour and works once. If you asked for nothing, ignore this message."}},
		mailValidated:    {"Your organisation is validated", []string{"{organisation} is validated in the key directory of Algeria Open Standard.", "You can now turn on two-step sign-in, then deposit your public key.", "{link}"}},
		mailRefused:      {"Your request was not validated", []string{"The request of {organisation} was not validated.", "Reason: {reason}", "You can correct the file and submit it again.", "{link}"}},
		mailClosed:       {"Your organisation is closed in the directory", []string{"{organisation} is recorded as having ceased to exist on {date}.", "Its keys stay published, so that seals made before that date can still be verified."}},
		mailKeyDeposited: {"A key was deposited", []string{"A public key was deposited on the account of {organisation}.", "Identifier: {kid}", "It will be published only after the proof of possession. If this deposit is not yours, change your password."}},
		mailKeyActive:    {"Your key is published", []string{"The key of {organisation} is published in the directory.", "Identifier: {kid}", "If this key is not yours, revoke it at once.", "{link}"}},
		mailKeyClosed:    {"A key was closed", []string{"The key {kid} of {organisation} is closed: it no longer seals, and stays published to verify earlier seals."}},
		mailKeyRevoked:   {"A key was revoked", []string{"The key {kid} of {organisation} is revoked.", "It must not be believed from {date} on.", "If this revocation is not yours, change your password and contact the directory."}},
	},
	"ar": {
		mailConfirm:      {"أكّدوا عنوانكم", []string{"افتحوا هذا الرابط لتأكيد عنوانكم وفتح حساب منظمتكم في دليل Algeria Open Standard.", "{link}", "الرابط صالح لمدة 48 ساعة. إن لم تطلبوا شيئًا فتجاهلوا هذه الرسالة."}},
		mailReset:        {"كلمة مرور جديدة", []string{"افتحوا هذا الرابط لاختيار كلمة مرور جديدة.", "{link}", "الرابط صالح لساعة واحدة ويُستعمل مرة واحدة. إن لم تطلبوا شيئًا فتجاهلوا هذه الرسالة."}},
		mailValidated:    {"تم اعتماد منظمتكم", []string{"تم اعتماد {organisation} في دليل Algeria Open Standard.", "يمكنكم تفعيل التحقق بخطوتين ثم إيداع مفتاحكم العمومي.", "{link}"}},
		mailRefused:      {"لم يُعتمد طلبكم", []string{"لم يُعتمد طلب {organisation}.", "السبب: {reason}", "يمكنكم تصحيح الملف وتقديمه من جديد.", "{link}"}},
		mailClosed:       {"منظمتكم مغلقة في الدليل", []string{"سُجّلت {organisation} على أنها توقفت عن النشاط بتاريخ {date}.", "تبقى مفاتيحها منشورة، حتى يبقى التحقق من الأختام السابقة لهذا التاريخ ممكنًا."}},
		mailKeyDeposited: {"تم إيداع مفتاح", []string{"أُودع مفتاح عمومي في حساب {organisation}.", "المعرّف: {kid}", "لن يُنشر إلا بعد إثبات الحيازة. إن لم يكن هذا الإيداع منكم فغيّروا كلمة المرور."}},
		mailKeyActive:    {"تم نشر مفتاحكم", []string{"نُشر مفتاح {organisation} في الدليل.", "المعرّف: {kid}", "إن لم يكن هذا المفتاح مفتاحكم فألغوه فورًا.", "{link}"}},
		mailKeyClosed:    {"تم إغلاق مفتاح", []string{"أُغلق المفتاح {kid} الخاص بـ {organisation}: لم يعد يُستعمل للختم، ويبقى منشورًا للتحقق من الأختام السابقة."}},
		mailKeyRevoked:   {"تم إلغاء مفتاح", []string{"أُلغي المفتاح {kid} الخاص بـ {organisation}.", "لا يُعتدّ به ابتداءً من {date}.", "إن لم يكن هذا الإلغاء منكم فغيّروا كلمة المرور واتصلوا بالدليل."}},
	},
}

// send writes an e-mail and sends it after the answer: a mail server that is
// slow or down never holds a request, and never fails it.
func (s *Server) send(to, lang string, kind mailKind, vars map[string]string) {
	texts, ok := mailTexts[lang]
	if !ok {
		texts = mailTexts["en"]
	}
	t := texts[kind]
	var plain, rich []string
	for _, line := range t.lines {
		text, show, link := line, true, ""
		for name, value := range vars {
			if !strings.Contains(text, "{"+name+"}") {
				continue
			}
			if value == "" {
				show = false
			}
			if name == "link" && text == "{link}" {
				link = value
			}
			text = strings.ReplaceAll(text, "{"+name+"}", value)
		}
		if !show || strings.Contains(text, "{") {
			continue
		}
		plain = append(plain, text)
		if link != "" {
			rich = append(rich, `<p><a href="`+html.EscapeString(link)+`">`+html.EscapeString(link)+`</a></p>`)
		} else {
			rich = append(rich, "<p>"+html.EscapeString(text)+"</p>")
		}
	}
	dir := "ltr"
	if lang == "ar" {
		dir = "rtl"
	}
	m := mail.Message{
		To:      to,
		Subject: t.subject,
		Text:    strings.Join(plain, "\n\n") + "\n\nAlgeria Open Standard\n",
		HTML:    `<div dir="` + dir + `" style="font:16px/1.6 system-ui,sans-serif;max-width:34em">` + strings.Join(rich, "") + `<p style="color:#666">Algeria Open Standard</p></div>`,
	}
	deliver := func() {
		ctx, cancel := background()
		defer cancel()
		if err := s.Mail.Send(ctx, m); err != nil {
			// what failed is said without the address: a log is not where addresses are kept
			log.Printf("e-mail %q not sent: %v", kind, err)
		}
	}
	if s.SyncMail {
		deliver()
		return
	}
	go deliver()
}
