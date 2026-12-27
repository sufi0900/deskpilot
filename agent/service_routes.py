"""Extensible connector capability selection, with exact identity and no write replay."""
from .browser_routes import browser_route
class ServiceRoutes:
    def __init__(self,gmail):self.connectors={'gmail':gmail}
    async def select(self,service,operation,account_id=None,draft_id=None,browser_state=None,tab_id=None,uncertain=False):
        if operation not in ('read','inspect_forms','create','edit','attach'):raise ValueError('INVALID_ARGUMENTS: Select a supported draft/browser operation.')
        if uncertain:return {'route':None,'available':False,'reconciliation':'required','reason':'Inspect the uncertain write in its original route. No automatic fallback may replay it.'}
        connector=self.connectors.get(service);status=connector.status() if connector else {'implemented':False,'accounts':[]};api=None
        # An API draft ID and a browser form ID are distinct, never guessed mappings.
        if connector and account_id and operation in ('read','create','edit') and (operation=='create' or draft_id):
            try:
                await connector.probe(account_id);api={'route':'gmail_api','account_id':account_id,'draft_id':draft_id,'available':True,'health':'probed'}
            except ValueError as error:api={'route':'gmail_api','available':False,'errorCode':str(error).split(':')[0]}
            if api['available']:return {**api,'service':service,'operation':operation,'reconciliation':'not_required','note':'Exact API account/draft selected. Browser login is not API authorization.'}
        browser=None
        if account_id and api and not api['available']:return {'route':None,'available':False,'service':service,'operation':operation,'api':api,'reason':'The exact API target is unavailable. Inspect and explicitly select the matching browser account/dialog before browser execution; no API setup is required to use a separately selected permitted browser target.','account_mapping_required':True,'reconciliation':'not_required'}
        if browser_state is not None and tab_id is not None:
            try:browser=browser_route(browser_state,tab_id,operation if operation in ('read','inspect_forms','edit','attach') else 'inspect_forms')
            except ValueError:pass
        return {'route':'personal_extension' if browser and browser['available'] else None,'available':bool(browser and browser['available']),'service':service,'operation':operation,'tab_id':tab_id,'api':api or {'implemented':status['implemented'],'required':False,'reason':'No compatible exact connected API target supplied.'},'reason':'Use the permitted browser target; an API key is not required.' if browser and browser['available'] else 'No compatible authorized route is ready. Inspect the exact account/tab and its permissions.','target_mapping':'API account/draft and browser account/dialog are distinct. A proposed route does not transfer content or target identity automatically.','reconciliation':'not_required'}
