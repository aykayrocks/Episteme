/**
 * Continent, country, then the other words that people use for it. The names are the same as PLACES in
 * the backend's trends_words.py.
 */
const PLACES = `
Africa: Algeria; Angola; Benin; Botswana; Burkina Faso; Burundi; Cameroon; DR Congo | Congo; Egypt | Egyptian | Cairo; Ethiopia | Ethiopian | Addis Ababa; Ghana | Ghanaian | Accra; Ivory Coast | Côte d'Ivoire; Kenya | Kenyan | Nairobi; Libya; Madagascar; Malawi; Mali; Mauritius; Morocco | Moroccan; Mozambique; Namibia; Niger; Nigeria | Nigerian | Lagos; Rwanda; Senegal | Dakar; Sierra Leone; Somalia; South Africa | South African | Johannesburg | Cape Town; Sudan; Tanzania; Tunisia | Tunisian; Uganda | Ugandan | Kampala; Zambia; Zimbabwe
Asia: Afghanistan; Armenia; Azerbaijan; Bangladesh | Bangladeshi | Dhaka; Bahrain; Bhutan; Cambodia; China | Chinese | Beijing | Shanghai | Wuhan | Guangzhou | Shenzhen | Chengdu | Xi'an | Tianjin | Hangzhou; Hong Kong; India | Indian | Delhi | Mumbai | Bengaluru | Bangalore | Chennai | Hyderabad | Kolkata; Indonesia | Indonesian | Jakarta; Iran | Iranian | Tehran; Iraq | Iraqi | Baghdad; Israel | Israeli; Japan | Japanese | Tokyo; Kazakhstan; Kuwait; Kyrgyzstan; Laos; Lebanon | Lebanese; Malaysia | Malaysian | Kuala Lumpur; Mongolia | Ulaanbaatar; Myanmar; Nepal | Nepalese | Kathmandu; Oman; Pakistan | Pakistani | Lahore | Karachi; Palestine | Palestinian; Philippines | Filipino | Manila; Qatar; Saudi Arabia | Saudi | Riyadh; Singapore; South Korea | Korean | Seoul; Sri Lanka | Colombo; Syria; Taiwan | Taiwanese | Taipei; Tajikistan; Thailand | Thai | Bangkok; Türkiye | Turkish | Istanbul | Ankara; United Arab Emirates | Dubai; Uzbekistan; Vietnam | Vietnamese | Hanoi | Ho Chi Minh City; Yemen
Europe: Albania; Austria | Austrian | Vienna; Belarus; Belgium | Belgian; Bosnia; Bulgaria | Bulgarian | Sofia; Croatia | Croatian; Cyprus; Czechia | Czech Republic | Prague; Denmark | Danish | Copenhagen; Estonia; Finland | Finnish | Helsinki; France | Paris; Germany | Berlin; Greece | Greek | Athens; Hungary | Hungarian | Budapest; Iceland; Ireland | Dublin; Italy | Italian | Milan | Rome; Kosovo; Latvia; Lithuania; Luxembourg; Malta; Moldova; Montenegro; Netherlands | Amsterdam; North Macedonia; Norway | Norwegian | Oslo; Poland | Polish | Warsaw | Krakow; Portugal | Lisbon; Romania | Romanian | Bucharest; Russia | Russian Federation | Moscow; Serbia | Serbian | Belgrade; Slovakia; Slovenia; Spain | Madrid | Barcelona; Sweden | Swedish | Stockholm; Switzerland | Swiss; Ukraine | Ukrainian | Kyiv; United Kingdom | UK | England | Scotland | Wales | London | Britain
North America: Canada | Canadian | Toronto | Ontario | British Columbia; Costa Rica; Cuba; Dominican Republic; El Salvador; Guatemala; Haiti; Honduras; Jamaica; Mexico | Mexican | Mexico City; Nicaragua; Panama; Trinidad and Tobago; United States | USA | U.S. | US | California | Los Angeles | New York City | Texas | Florida
South America: Argentina | Argentine | Buenos Aires; Bolivia; Brazil | Brazilian | São Paulo | Rio de Janeiro; Chile | Chilean | Santiago; Colombia | Colombian | Bogotá | Medellín; Ecuador | Ecuadorian | Quito; Guyana; Paraguay; Peru | Peruvian | Lima; Uruguay; Venezuela
Oceania: Australia | Australian | Sydney | Melbourne; Fiji; New Zealand; Papua New Guinea
`

type Country = { country: string; continent: string }

const COUNTRIES = new Map<string, Country>(
  PLACES.trim()
    .split('\n')
    .flatMap((line) => {
      const [continent, countries] = line.split(': ')
      return countries.split('; ').flatMap((names) => {
        const all = names.split(' | ')
        return all.map((name): [string, Country] => [name, { country: all[0], continent }])
      })
    }),
)

/** The country that a name stands for, or undefined if we do not know it, such as "Global". */
export const countryOf = (name: string) => COUNTRIES.get(name)

/** Oceania is left out, because few people live there, so it is missing from nearly every comparison. */
export const CONTINENTS = ['Africa', 'Asia', 'Europe', 'North America', 'South America']
