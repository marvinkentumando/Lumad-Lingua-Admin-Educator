export interface FacebookPostItem {
  id: string;
  message: string;
  created_time: string;
  author: string;
  permalink_url?: string;
}

const MOCK_MANSAKA_FACEBOOK_POSTS: FacebookPostItem[] = [
  {
    id: 'fb_01',
    message: 'Maayad na allaw! Nalipay gid ako nga nagtuon sa Mansaka language karon. Maayad kaayo ang mga leksyon.',
    created_time: new Date(Date.now() - 3600000 * 2).toISOString(),
    author: 'Mansaka Culture Hub',
  },
  {
    id: 'fb_02',
    message: 'Lisud gamay ang paglitok sa ubang pulong apan nindot kaayo ang pagkat-on sa atong kultura ug lumad nga pinulongan.',
    created_time: new Date(Date.now() - 3600000 * 5).toISOString(),
    author: 'Davao Oriental Youth',
  },
  {
    id: 'fb_03',
    message: 'Salamat gid sa tanan nga nagsuporta sa Lumad Lingua app! Aton ipasigarbo ang pinulongang Mansaka.',
    created_time: new Date(Date.now() - 3600000 * 12).toISOString(),
    author: 'Indigenous Voices PH',
  },
  {
    id: 'fb_04',
    message: 'Way labot kining pamaagi kung dili nato ampingan ang atong lumad nga panulundon.',
    created_time: new Date(Date.now() - 3600000 * 24).toISOString(),
    author: 'Community Watch',
  },
  {
    id: 'fb_05',
    message: 'Nindot ug bililhon kaayo ang mga flashcards ug mga leksyon sa kabataan diri sa komunidad.',
    created_time: new Date(Date.now() - 3600000 * 36).toISOString(),
    author: 'Compostela Valley Teachers',
  },
];

export async function fetchMansakaFacebookPosts(accessToken?: string): Promise<FacebookPostItem[]> {
  try {
    if (!accessToken || !accessToken.trim()) {
      return MOCK_MANSAKA_FACEBOOK_POSTS;
    }
    const url = `https://graph.facebook.com/v18.0/search?q=Mansaka&type=post&access_token=${encodeURIComponent(accessToken)}`;
    const res = await fetch(url);
    if (!res.ok) {
      console.warn('Facebook Graph API fetch returned non-OK status, falling back to community feed mock data.');
      return MOCK_MANSAKA_FACEBOOK_POSTS;
    }
    const data = await res.json();
    if (data && Array.isArray(data.data) && data.data.length > 0) {
      return data.data.map((p: any, idx: number) => ({
        id: p.id ?? `fb_api_${idx}`,
        message: p.message ?? p.story ?? 'Mansaka community post',
        created_time: p.created_time ?? new Date().toISOString(),
        author: p.from?.name ?? 'Mansaka Community Member',
        permalink_url: p.permalink_url,
      }));
    }
    return MOCK_MANSAKA_FACEBOOK_POSTS;
  } catch (err) {
    console.warn('Facebook Graph API error, using community feed fallback:', err);
    return MOCK_MANSAKA_FACEBOOK_POSTS;
  }
}
