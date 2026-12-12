from sqlalchemy import create_engine, text
from sqlalchemy.exc import SQLAlchemyError


def database_is_available(database_url: str) -> bool:
    engine = create_engine(database_url)
    try:
        with engine.connect() as connection:
            connection.execute(text("SELECT 1"))
    except SQLAlchemyError:
        return False
    finally:
        engine.dispose()

    return True
