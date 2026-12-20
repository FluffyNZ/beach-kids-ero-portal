// The starting wording for the whānau handbook: the approved Stage 1 design's text, as a first draft.
// Nothing here is public until someone presses Publish in Settings → Whānau handbook.
import type { HandbookContent } from "@/lib/handbook/content";

/** The editable shape: links and the logo are worked out when it's cleaned, so they aren't typed here. */
export type HandbookDraft = Omit<HandbookContent, "updated" | "centre"> & { centre: Omit<HandbookContent["centre"], "phoneHref" | "textHref" | "logo"> & { logo?: string } };

export const HANDBOOK_DEFAULT: HandbookDraft = {
 "centre": {
  "slug": "beach-kids",
  "name": "Beach Kids Waihī",
  "phone": "07 863 9022",
  "text": "027 600 0705",
  "email": "info@beachkids.co.nz",
  "address": "4 Elliot Street, Waihī",
  "mapsUrl": "https://www.google.com/maps/search/?api=1&query=Beach+Kids+Early+Learning+Centre+Waihi"
 },
 "home": {
  "eyebrow": "Beach Kids Waihī",
  "title": "Kia ora, whānau!",
  "lead": "We’re so glad you’re joining us. Let’s get that first day sorted.",
  "heroImage": null,
  "listTitle": "Good to know"
 },
 "topics": [
  {
   "id": "first-day",
   "title": "Your first day",
   "icon": "sun",
   "feature": "apricot",
   "blocks": [
    {
     "type": "text",
     "text": "Come on in and say kia ora. We’ll show you where to pop the bag and lunchbox, and help you settle in. Is there a favourite song, a special toy or a little trick that helps at sleep time? We’d love to know."
    },
    {
     "type": "text",
     "text": "When you’re ready to head off, give your little one a cuddle and let them know you’re going. If you get to the car and want to know how they’re doing, give us a ring. We’re always happy to hear from you."
    },
    {
     "type": "contact",
     "actions": [
      "call"
     ]
    },
    {
     "type": "note",
     "tone": "mint",
     "title": "Coming for a settling visit?",
     "text": "Settling visits go at your child’s pace, on dates that suit your family. Stay and play together, have a look around and get to know your child’s kaiako. Want another visit before the first day? Just let us know."
    },
    {
     "type": "details",
     "summary": "Still sorting paperwork?",
     "text": "If we’ve asked you for anything, please bring it in with you and hand it to us at the office. That might be:",
     "items": [
      "Signed enrolment forms",
      "Something that shows your child’s name and date of birth, like a birth certificate or passport",
      "Their immunisation record",
      "Medical, allergy or care plan details",
      "Any custody or access arrangements we need to know about"
     ],
     "after": "Please don’t email these. Bring them in and we’ll go through them with you privately."
    }
   ]
  },
  {
   "id": "what-to-pack",
   "title": "What to pack",
   "icon": "bag",
   "feature": "mint",
   "blocks": [
    {
     "type": "lead",
     "text": "Pop a name on everything you can. We see a lot of little socks!"
    },
    {
     "type": "note",
     "tone": "apricot",
     "icon": "lunch",
     "title": "Nut-free lunchboxes",
     "text": "Please pack enough kai for morning tea, lunch and afternoon tea."
    },
    {
     "type": "checklist",
     "title": "In the bag",
     "items": [
      "Named lunchbox",
      "Named drink bottle",
      "2–3 changes of clothes",
      "Wet bag for damp clothes",
      "Sunhat or raincoat for the weather"
     ]
    },
    {
     "type": "note",
     "tone": "soft",
     "title": "If your little one needs them",
     "text": "Pack nappies, a dummy or a favourite comfort toy for settling in.\n\n**Bringing medicine?** Please hand it straight to a kaiako and complete the form with them."
    }
   ]
  },
  {
   "id": "away-or-late",
   "title": "Away or running late?",
   "icon": "clock",
   "blocks": [
    {
     "type": "text",
     "text": "Let us know as soon as you can. A call, a text or an email is fine. If you’ve got a holiday coming up, tell us the dates."
    },
    {
     "type": "contact",
     "actions": [
      "call",
      "text",
      "email"
     ]
    },
    {
     "type": "text",
     "text": "Need an extra day or a different pick-up time? Check with us first so we can see what’s available. It’s booked once we’ve confirmed it with you."
    },
    {
     "type": "note",
     "tone": "soft",
     "title": "Fees while you’re away",
     "text": "Your fee agreement explains what’s charged for days your child is away. Any questions, have a look at [Fees & help with costs](#fees)."
    }
   ]
  },
  {
   "id": "drop-off-pick-up",
   "title": "Drop-off & pick-up",
   "icon": "home",
   "blocks": [
    {
     "type": "text",
     "text": "Please sign in and out on the foyer tablet each day. If you’ve forgotten your code, come and see us."
    },
    {
     "type": "text",
     "text": "If someone different is collecting, talk to us beforehand so we can check they’re authorised. We’ll only let your child go with someone you’ve told us about."
    },
    {
     "type": "text",
     "text": "Please keep your emergency contacts up to date. A quick word at drop-off is all it takes."
    }
   ]
  },
  {
   "id": "rooms-routines",
   "title": "Our rooms & daily routines",
   "icon": "heart",
   "blocks": [
    {
     "type": "rooms",
     "rooms": [
      {
       "name": "Tainui",
       "who": "Our youngest tamariki",
       "text": "Tell us how feeds and sleeps work at home so we can follow those familiar routines.",
       "photo": null
      },
      {
       "name": "Ohinemuri",
       "who": "Our toddlers",
       "text": "Expect plenty of messy play and little moments of ‘I can do it myself!’",
       "photo": null
      },
      {
       "name": "Pukewa",
       "who": "Our older tamariki",
       "text": "Bigger projects, friendships and getting ready for the move to school.",
       "photo": null
      }
     ]
    },
    {
     "type": "text",
     "text": "We share stories and photos of your child’s learning on Storypark. We’ll send you an invitation to join within your first few weeks. At pick-up, ask us anything: how they ate, how they slept and what they got stuck into."
    },
    {
     "type": "details",
     "summary": "Outings and excursions",
     "text": "We love getting out and about. When you enrol, we ask for your written approval for our regular outings: where we go, how we get there and how many adults come along. For anything else, like a special trip, we’ll ask for your written approval beforehand, every time. This handbook isn’t a permission form."
    },
    {
     "type": "details",
     "summary": "Our Beach Kids story",
     "text": "Beach Kids is a locally owned early learning centre in Waihī, for tamariki from six months to five years. We’re a family-run centre, and we believe little people learn best through play, alongside kaiako who really know them."
    }
   ]
  },
  {
   "id": "illness-allergies-medicines",
   "title": "Illness, allergies & medicines",
   "icon": "medical",
   "blocks": [
    {
     "type": "text",
     "text": "If your little one is unwell, please keep them home and let us know."
    },
    {
     "type": "note",
     "tone": "apricot",
     "title": "Vomiting or diarrhoea",
     "text": "Please wait at least **48 hours after the last episode** before coming back."
    },
    {
     "type": "text",
     "text": "For other illnesses, check our Child health and wellbeing policy or give us a ring if you’re unsure. Ask at the office and we’ll show you the policy or email you a copy."
    },
    {
     "type": "contact",
     "actions": [
      "call"
     ]
    },
    {
     "type": "details",
     "summary": "Allergies, special sunblock or a care plan",
     "text": "Have a quiet word with your child’s kaiako, or ask to talk with us privately. We’ll write down what your child needs and make sure the whole team knows."
    },
    {
     "type": "details",
     "summary": "Medicine at Beach Kids",
     "text": "We can only give medicine with your written permission. Please hand it straight to a kaiako, never leave it in a bag, and complete the form with them."
    }
   ]
  },
  {
   "id": "fees",
   "title": "Fees & help with costs",
   "icon": "card",
   "blocks": [
    {
     "type": "text",
     "text": "Your fee agreement shows what you’ll pay for your booked days. If you’re unsure about a charge or want a hand with forms, come and have a chat with us."
    },
    {
     "type": "details",
     "summary": "Fee schedule, changes and days away",
     "items": [
      "**Our fee schedule:** ask at the office for the current one.",
      "**Changing your days:** talk to us first. A change starts once we’ve agreed it with you.",
      "**Days away and holidays:** your fee agreement explains what’s charged when your child is away or we’re closed."
     ]
    },
    {
     "type": "links",
     "title": "Help with costs",
     "links": [
      {
       "label": "20 Hours ECE",
       "text": "For three to five year olds. Ask us how it works with your booked hours.",
       "href": "https://www.education.govt.nz/parents-and-caregivers/early-learning/available-assistance/20-hours-funding-early-childhood-education"
      },
      {
       "label": "Childcare Subsidy",
       "text": "Help from Work and Income, depending on your situation. We can help with the form.",
       "href": "https://www.workandincome.govt.nz/products/a-z-benefits/childcare-subsidy.html"
      },
      {
       "label": "FamilyBoost",
       "text": "Claim back some of your fees from Inland Revenue each quarter, using your invoices or a quarterly statement from us.",
       "href": "https://www.ird.govt.nz/familyboost/claim-your-familyboost"
      }
     ]
    }
   ]
  },
  {
   "id": "policies-contacts",
   "title": "Policies, contacts & feedback",
   "icon": "book",
   "blocks": [
    {
     "type": "text",
     "text": "Have a question or something you’d like us to do differently? You’re welcome to speak with your child’s kaiako or ask to talk with management in private."
    },
    {
     "type": "contact",
     "actions": [
      "call",
      "email",
      "directions"
     ]
    },
    {
     "type": "details",
     "summary": "Raising a concern",
     "items": [
      "**Start with a chat.** Talk with your child’s kaiako, or ask for a private word with management.",
      "**Put it in writing.** If you’d like to make a formal complaint, email or hand a letter to management. Ask us for our complaints procedure and we’ll give you a copy.",
      "**Still not right?** You can contact the Education Review Office at [ero.govt.nz](https://www.ero.govt.nz)."
     ],
     "ordered": true
    },
    {
     "type": "details",
     "summary": "Our policies",
     "text": "Our policies are kept at the office. Ask any time and we’ll show you one or email you a copy. We’ll let you know when a policy is up for review, and we’d love your thoughts."
    },
    {
     "type": "directory",
     "summary": "Where to find more information",
     "rows": [
      {
       "label": "The rules we follow",
       "text": "[Early childhood regulations](https://www.legislation.govt.nz/regulation/public/2008/0204/latest/whole.html) and the [licensing criteria for centres](https://www.ero.govt.nz/early-learning/licensing-and-regulatory-requirements/licensing-criteria-for-centre-based-ece-services)."
      },
      {
       "label": "Our licence",
       "text": "On display in the foyer. We’ll tell you if anything about it changes."
      },
      {
       "label": "Our latest ERO report",
       "text": "Search for Beach Kids at [ero.govt.nz](https://www.ero.govt.nz), or ask us for a copy."
      },
      {
       "label": "Our kaiako",
       "text": "Names and qualifications are on display in the foyer."
      },
      {
       "label": "Your child’s information",
       "text": "Ask us any time. We’ll share your own child’s records with you privately."
      },
      {
       "label": "Fees",
       "text": "See [Fees & help with costs](#fees)."
      },
      {
       "label": "Getting involved",
       "text": "Come on a trip, share a skill or a story, or tell us what you’d like to see. Just ask your child’s kaiako."
      },
      {
       "label": "Reviews and consultation",
       "text": "We’ll let you know when a policy or a part of our programme is being reviewed."
      },
      {
       "label": "Ministry funding",
       "text": "Ask at the office to see how much funding we receive and how it’s spent."
      }
     ]
    }
   ]
  }
 ]
};
